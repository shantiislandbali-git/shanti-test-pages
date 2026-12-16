"""Command line:

  python -m autocheck.cli grade examples/submissions/setup-cues-revision.json [--offline]
  python -m autocheck.cli daily [--offline]            # read LMS queue, grade, audit, print cards
  python -m autocheck.cli approve 1042 [--reply-file edited.txt] [--verdict revision]
  python -m autocheck.cli reject 1042
  python -m autocheck.cli publish 1042 --confirm       # only drafts with status approved/edited
"""
import argparse
import json
import sys
from datetime import date
from pathlib import Path

from .auditor import audit_rules, audit_with_claude
from .card import render_card
from .config import Settings
from .drafts import load_draft, save_draft, set_status
from .grader import enforce_signature, force_owner_on_health, grade_offline, grade_with_claude
from .models import Audit, Review, Submission
from .rubrics import load_rubrics, rubric_for

NEVER_PUBLISHED = ("needs_teacher", "needs_owner")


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


def audit(sub: Submission, review: Review, settings: Settings, offline: bool) -> Audit:
    """Second, independent agent. Offline = rule checks only."""
    rubric = rubric_for(load_rubrics(settings.rubrics_dir), sub.topic)
    if offline or rubric is None or review.verdict == "needs_teacher":
        return audit_rules(sub, review)
    return audit_with_claude(sub, rubric, review, settings)


def check(sub: Submission, settings: Settings, offline: bool) -> tuple[Review, Audit]:
    review = force_owner_on_health(sub, grade(sub, settings, offline))
    return review, audit(sub, review, settings, offline)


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
        review, au = check(sub, s, args.offline)
        save_draft(folder, sub, review, au)
        print(render_card(sub, review, au))
    elif args.cmd == "daily":
        from .lms import LmsClient
        lms = LmsClient(s)
        subs = lms.pending_submissions()
        if not subs:
            print("Новых домашек нет.")
        # health cases first, so the owner sees them at the top
        results = [(sub, *check(sub, s, args.offline)) for sub in subs]
        results.sort(key=lambda x: x[1].verdict != "needs_owner")
        for sub, review, au in results:
            save_draft(folder, sub, review, au)
            print(render_card(sub, review, au), "\n---")
    elif args.cmd == "approve":
        reply = enforce_signature(Path(args.reply_file).read_text(encoding="utf-8")) if args.reply_file else None
        dd = load_draft(folder, args.id)
        sub, review = Submission(**dd["submission"]), Review(**dd["review"])
        if args.verdict:
            review.verdict = args.verdict
        # the owner's decision on a health case counts as the escalation answer; the rest of the checks still run
        au = audit_rules(sub, review, reply if reply is not None else dd["final_reply"])
        if review.verdict not in NEVER_PUBLISHED:
            au.issues = [i for i in au.issues if i.kind != "health"]
            au.status = "fix" if au.issues else "pass"
        dd = set_status(folder, args.id, "edited" if reply else "approved", final_reply=reply,
                        verdict=args.verdict, audit=au)
        print(f"#{args.id}: {dd['status']} · аудит: {au.status}")
        for i in au.issues:
            print(" -", i.detail_ru)
    elif args.cmd == "reject":
        print(f"#{args.id}: {set_status(folder, args.id, 'rejected')['status']}")
    elif args.cmd == "publish":
        dd = load_draft(folder, args.id)
        if dd["status"] not in ("approved", "edited"):
            sys.exit(f"#{args.id} is '{dd['status']}': only approved drafts can be published")
        if dd["review"]["verdict"] in NEVER_PUBLISHED:
            sys.exit(f"{dd['review']['verdict']} drafts are never published: the owner picks a verdict first")
        if (dd.get("audit") or {}).get("status") != "pass":
            sys.exit("Pre-send audit has not passed: fix the reply and approve again")
        if not args.confirm:
            sys.exit("Add --confirm to publish to the LMS")
        from .lms import LmsClient
        decision = "revision_requested" if dd["review"]["verdict"] == "revision" else "approved"
        LmsClient(s).publish_review(args.id, decision, dd["final_reply"], approved_by_owner=True)
        set_status(folder, args.id, "published")
        print(f"#{args.id}: published ({decision})")


if __name__ == "__main__":
    main()
