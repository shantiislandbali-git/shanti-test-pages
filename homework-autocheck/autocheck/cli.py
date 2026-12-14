"""Command line:

  python -m autocheck.cli grade examples/submissions/setup-cues-revision.json [--offline]
  python -m autocheck.cli daily [--offline]            # read LMS queue, draft replies, print cards
  python -m autocheck.cli approve 1042 [--reply-file edited.txt] [--verdict revision]
  python -m autocheck.cli reject 1042
  python -m autocheck.cli publish 1042 --confirm       # only drafts with status approved/edited
"""
import argparse
import json
import sys
from datetime import date
from pathlib import Path

from .card import render_card
from .config import Settings
from .drafts import load_draft, save_draft, set_status
from .grader import enforce_signature, grade_offline, grade_with_claude
from .models import Review, Submission
from .rubrics import load_rubrics, rubric_for


def grade(sub: Submission, settings: Settings, offline: bool) -> Review:
    rubric = rubric_for(load_rubrics(settings.rubrics_dir), sub.topic)
    if rubric is None:
        return Review(verdict="needs_teacher", confidence="low", criteria=[],
                      summary_for_owner=f"Нет рубрики для темы «{sub.topic}».", reply_to_student="",
                      reasons_needs_teacher="no rubric")
    if rubric.get("human_only"):
        return Review(verdict="needs_teacher", confidence="high", criteria=[],
                      summary_for_owner="Задание с файлами: проверяет человек.", reply_to_student="",
                      reasons_needs_teacher="human_only topic (files)")
    return grade_offline(sub, rubric) if offline else grade_with_claude(sub, rubric, settings)


def submission_from_row(row: dict, thread: list[dict]) -> Submission:
    """Map one queue row of the LMS API to a Submission. Field names are checked at pilot start."""
    return Submission(
        id=int(row.get("submission_id") or row.get("id")),
        topic=row.get("topic_title") or row.get("topic", ""),
        lesson=row.get("lesson_title") or row.get("lesson", ""),
        attempt=int(row.get("attempt_number") or row.get("attempt") or 1),
        student_first_name=(row.get("student_name") or "").split(" ")[0],
        submitted_at=row.get("submitted_at", ""),
        text=row.get("notes") or row.get("text") or "",
        links=row.get("links") or [],
        previous_thread=[f"{m.get('role', '')}: {m.get('body', '')}" for m in thread],
    )


def main(argv=None):
    ap = argparse.ArgumentParser(prog="autocheck")
    sp = ap.add_subparsers(dest="cmd", required=True)
    g = sp.add_parser("grade"); g.add_argument("file"); g.add_argument("--offline", action="store_true")
    d = sp.add_parser("daily"); d.add_argument("--offline", action="store_true")
    a = sp.add_parser("approve"); a.add_argument("id", type=int); a.add_argument("--reply-file"); a.add_argument("--verdict")
    r = sp.add_parser("reject"); r.add_argument("id", type=int)
    p = sp.add_parser("publish"); p.add_argument("id", type=int); p.add_argument("--confirm", action="store_true")
    args = ap.parse_args(argv)
    s = Settings()
    folder = s.drafts_dir / date.today().isoformat()

    if args.cmd == "grade":
        sub = Submission(**json.loads(Path(args.file).read_text(encoding="utf-8")))
        review = grade(sub, s, args.offline)
        save_draft(folder, sub, review)
        print(render_card(sub, review))
    elif args.cmd == "daily":
        from .lms import LmsClient
        lms = LmsClient(s)
        rows = lms.queue()
        if not rows:
            print("Новых домашек нет.")
        for row in rows:
            thread = lms.topic_comments(int(row.get("topic_id", 0))) if row.get("topic_id") else []
            sub = submission_from_row(row, thread)
            review = grade(sub, s, args.offline)
            save_draft(folder, sub, review)
            print(render_card(sub, review), "\n---")
    elif args.cmd == "approve":
        reply = enforce_signature(Path(args.reply_file).read_text(encoding="utf-8")) if args.reply_file else None
        dd = set_status(folder, args.id, "edited" if reply else "approved", final_reply=reply, verdict=args.verdict)
        print(f"#{args.id}: {dd['status']}")
    elif args.cmd == "reject":
        print(f"#{args.id}: {set_status(folder, args.id, 'rejected')['status']}")
    elif args.cmd == "publish":
        dd = load_draft(folder, args.id)
        if dd["status"] not in ("approved", "edited"):
            sys.exit(f"#{args.id} is '{dd['status']}': only approved drafts can be published")
        if dd["review"]["verdict"] == "needs_teacher":
            sys.exit("needs_teacher drafts are never published automatically")
        if not args.confirm:
            sys.exit("Add --confirm to publish to the LMS")
        from .lms import LmsClient
        decision = "revision_requested" if dd["review"]["verdict"] == "revision" else "approved"
        LmsClient(s).publish_review(args.id, decision, dd["final_reply"], approved_by_owner=True)
        set_status(folder, args.id, "published")
        print(f"#{args.id}: published ({decision})")


if __name__ == "__main__":
    main()
