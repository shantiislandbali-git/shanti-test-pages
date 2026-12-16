"""Access to the LMS homework module REST API (theme module, namespace shanti/v1).

Checked read-only on the live LMS on 16.12.2026:
  GET  /homework/queue                                   rows per student x homework lesson (module),
                                                         keys user_id, lesson_id, aggregate_state, ...
  GET  /homework/lessons/{lesson_id}/review?student_id=N topics[] with topic, state.current, submission
                                                         {id, payload.notes, attempt_number}, comments[]
  POST /homework/submissions/{submission_id}/review      body {decision: approved|revision_requested, note}
                                                         allowed for the student's assigned reviewer or an admin.
When every topic of a homework lesson is approved, the LMS itself marks the lesson complete and
the next module unlocks. The bot does not touch progress directly.
Auth: WordPress application password of a dedicated reviewer account.
"""
import httpx

from .config import Settings
from .models import Submission

PENDING = "under_review"


class LmsClient:
    def __init__(self, settings: Settings, http: httpx.Client | None = None):
        if http is None:
            if not (settings.wp_base_url and settings.wp_user and settings.wp_app_password):
                raise RuntimeError("Set WP_BASE_URL, WP_USER and WP_APP_PASSWORD (see .env.example)")
            http = httpx.Client(base_url=settings.wp_base_url.rstrip("/") + "/wp-json/shanti/v1",
                                auth=(settings.wp_user, settings.wp_app_password), timeout=30)
        self.http = http

    def queue(self) -> list[dict]:
        r = self.http.get("/homework/queue")
        r.raise_for_status()
        return r.json().get("rows", [])

    def lesson_review(self, lesson_id: int, student_id: int) -> dict:
        r = self.http.get(f"/homework/lessons/{lesson_id}/review", params={"student_id": student_id})
        r.raise_for_status()
        return r.json()

    def pending_submissions(self) -> list[Submission]:
        """Every topic waiting for review, as a Submission with its comment thread."""
        out = []
        for row in self.queue():
            if row.get("aggregate_state") not in (PENDING, "revision_requested"):
                continue  # revision_requested rows can hold a fresh resubmission in one topic
            bundle = self.lesson_review(int(row["lesson_id"]), int(row["user_id"]))
            for t in bundle.get("topics", []):
                if (t.get("state") or {}).get("current") == PENDING and t.get("submission"):
                    out.append(submission_from_topic(row, t))
        return out

    def publish_review(self, submission_id: int, decision: str, note: str, *, approved_by_owner: bool) -> dict:
        """Write the decision and note. Refuses unless the owner approved this exact draft."""
        if not approved_by_owner:
            raise PermissionError("Owner approval is required before publishing")
        if decision not in ("approved", "revision_requested"):
            raise ValueError("decision must be approved or revision_requested")
        r = self.http.post(f"/homework/submissions/{submission_id}/review", json={"decision": decision, "note": note})
        r.raise_for_status()
        return r.json()


def submission_from_topic(row: dict, t: dict) -> Submission:
    s, topic, payload = t["submission"], t.get("topic") or {}, (t["submission"].get("payload") or {})
    links = [v for k, v in payload.items() if k != "notes" and isinstance(v, str) and v.startswith("http")]
    for v in payload.values():
        if isinstance(v, list):
            links += [x if isinstance(x, str) else str(x.get("url", x)) for x in v]
    thread = [f"{'student' if c.get('is_student') else 'teacher'}: {c.get('body', '')}" for c in t.get("comments") or []]
    return Submission(
        id=int(s["id"]),
        topic=topic.get("title", ""),
        topic_id=int(topic.get("id") or 0),
        lesson=topic.get("lesson_title") or row.get("lesson_title", ""),
        lesson_id=int(row.get("lesson_id") or topic.get("lesson_id") or 0),
        student_id=int(row.get("user_id") or 0),
        attempt=int(s.get("attempt_number") or 1),
        student_first_name=(row.get("student_name") or "").split(" ")[0],
        submitted_at=s.get("submitted_at", ""),
        text=payload.get("notes", ""),
        links=links,
        previous_thread=thread,
    )
