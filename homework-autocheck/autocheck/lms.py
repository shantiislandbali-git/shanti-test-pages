"""Read-only access to the LMS homework module REST API, plus a guarded publish call.

Endpoints (theme module, namespace shanti/v1):
  GET  /wp-json/shanti/v1/homework/queue
  GET  /wp-json/shanti/v1/homework/topics/{topic_id}/comments
  POST /wp-json/shanti/v1/homework/submissions/{submission_id}/review   (publish - only after approval)
Auth: WordPress application password of a dedicated reviewer account.
"""
import httpx

from .config import Settings


class LmsClient:
    def __init__(self, settings: Settings):
        if not (settings.wp_base_url and settings.wp_user and settings.wp_app_password):
            raise RuntimeError("Set WP_BASE_URL, WP_USER and WP_APP_PASSWORD (see .env.example)")
        self.http = httpx.Client(base_url=settings.wp_base_url.rstrip("/") + "/wp-json/shanti/v1",
                                 auth=(settings.wp_user, settings.wp_app_password), timeout=30)

    def queue(self) -> list[dict]:
        r = self.http.get("/homework/queue")
        r.raise_for_status()
        return r.json().get("rows", [])

    def topic_comments(self, topic_id: int) -> list[dict]:
        r = self.http.get(f"/homework/topics/{topic_id}/comments")
        r.raise_for_status()
        return r.json()

    def publish_review(self, submission_id: int, decision: str, comment: str, *, approved_by_owner: bool) -> dict:
        """Write the decision and comment. Refuses unless the owner approved this exact draft."""
        if not approved_by_owner:
            raise PermissionError("Owner approval is required before publishing")
        if decision not in ("approved", "revision_requested"):
            raise ValueError("decision must be approved or revision_requested")
        r = self.http.post(f"/homework/submissions/{submission_id}/review",
                           json={"decision": decision, "comment": comment})
        r.raise_for_status()
        return r.json()
