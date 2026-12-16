import json
from pathlib import Path

import pytest

from autocheck import grader
from autocheck.card import render_card
from autocheck.cli import grade, main
from autocheck.config import ROOT, SIGNATURE, Settings
from autocheck.drafts import load_draft, save_draft, set_status
from autocheck.lms import LmsClient
from autocheck.models import Submission
from autocheck.rubrics import load_rubrics, rubric_for

EX = ROOT / "examples" / "submissions"


def sub(name):
    return Submission(**json.loads((EX / name).read_text()))


def test_all_rubrics_load():
    r = load_rubrics(ROOT / "rubrics")
    assert len(r) == 10
    assert rubric_for(r, "Setup Cues")["module"] == 1
    assert rubric_for(r, "setup cues") is not None


def test_signature_never_personal_name(monkeypatch):
    monkeypatch.setattr(grader, "FORBIDDEN_NAMES", ["Teachername"])
    out = grader.enforce_signature("Lovely work.\n\nWarmly, Teachername")
    assert "Teachername" not in out and out.endswith(SIGNATURE)
    out = grader.enforce_signature("Good.\n\nWarmly,\nTeachername")
    assert "Teachername" not in out


def test_offline_revision_when_sequence_missing():
    s = Settings()
    review = grade(sub("setup-cues-revision.json"), s, offline=True)
    assert review.verdict == "revision"
    assert any(not c.met for c in review.criteria)


def test_files_go_to_teacher():
    review = grade(sub("feedback-forms-files.json"), Settings(), offline=True)
    assert review.verdict == "needs_teacher"


def test_card_in_russian_has_actions():
    s = sub("reflection-approve.json")
    card = render_card(s, grade(s, Settings(), offline=True))
    assert "Домашка #9002" in card and "Отправить как есть" in card


def test_publish_requires_approval(tmp_path, monkeypatch):
    monkeypatch.setenv("DRAFTS_DIR", str(tmp_path))
    s = sub("setup-cues-revision.json")
    review = grade(s, Settings(), offline=True)
    from datetime import date
    folder = tmp_path / date.today().isoformat()
    save_draft(folder, s, review)
    monkeypatch.setattr("autocheck.cli.Settings", lambda: Settings(drafts_dir=tmp_path))
    with pytest.raises(SystemExit) as e:
        main(["publish", "9001", "--confirm"])
    assert "only approved" in str(e.value)
    main(["approve", "9001"])  # re-runs the audit rules on the approved text
    with pytest.raises(SystemExit) as e:
        main(["publish", "9001"])
    assert "--confirm" in str(e.value)
    assert load_draft(folder, 9001)["status"] == "approved"


def test_lms_client_refuses_without_owner():
    c = LmsClient.__new__(LmsClient)
    with pytest.raises(PermissionError):
        c.publish_review(1, "approved", "x", approved_by_owner=False)


def test_prompt_contains_rubric_and_no_ai_mentions_rule():
    s = sub("setup-cues-revision.json")
    rub = rubric_for(load_rubrics(ROOT / "rubrics"), s.topic)
    p = grader.build_prompt(s, rub, "style", "")
    assert "[all_sequences]" in p and "Alex" in p
    assert "Do not mention AI" in grader.SYSTEM


# --- 16.12: health escalation, pre-send audit, real LMS API shape ---------------------------------

from autocheck.auditor import audit_rules
from autocheck.cli import check
from autocheck.models import Review
from autocheck.sensitive import health_hits


def test_health_screen_only_own_health():
    assert health_hits("Ask students about injuries before class.") == []
    assert health_hits("My knee hurts since the retreat") == ["hurt"]
    assert health_hits("some days I want to die") == ["want to die"]


def test_health_case_goes_to_owner_and_is_not_publishable(tmp_path, monkeypatch):
    s = sub("reflection-health.json")
    review, au = check(s, Settings(), offline=True)
    assert review.verdict == "needs_owner" and review.health_sensitive
    assert review.owner_explanation_ru
    assert au.status == "escalate_owner"
    from datetime import date
    folder = tmp_path / date.today().isoformat()
    save_draft(folder, s, review, au)
    monkeypatch.setattr("autocheck.cli.Settings", lambda: Settings(drafts_dir=tmp_path))
    main(["approve", "9004"])  # approving without choosing a verdict keeps it with the owner
    with pytest.raises(SystemExit) as e:
        main(["publish", "9004", "--confirm"])
    assert "never published" in str(e.value)


def test_normal_case_passes_audit():
    s = sub("reflection-approve.json")
    review, au = check(s, Settings(), offline=True)
    assert review.verdict in ("approve", "approve_with_notes")
    assert au.status == "pass", au.issues


def test_audit_catches_name_ai_and_wrong_verdict(monkeypatch):
    monkeypatch.setattr("autocheck.auditor.FORBIDDEN_NAMES", ["Teachername"])
    s = sub("setup-cues-revision.json")
    review = Review(verdict="approve", confidence="high",
                    criteria=[{"id": "all_sequences", "met": False, "note": "x"}],
                    summary_for_owner="", reply_to_student="Great, the AI rubric says yes.\n\nWarmly, Teachername")
    kinds = {i.kind for i in audit_rules(s, review).issues}
    assert {"signature", "ai_mention", "verdict"} <= kinds


def test_publish_requires_audit_pass(tmp_path, monkeypatch):
    s = sub("setup-cues-revision.json")
    review = grade(s, Settings(), offline=True)
    from datetime import date
    folder = tmp_path / date.today().isoformat()
    save_draft(folder, s, review, None)
    set_status(folder, 9001, "approved")
    monkeypatch.setattr("autocheck.cli.Settings", lambda: Settings(drafts_dir=tmp_path))
    with pytest.raises(SystemExit) as e:
        main(["publish", "9001", "--confirm"])
    assert "audit" in str(e.value)


def _fake_lms(calls):
    import httpx

    def handler(req: httpx.Request):
        calls.append(req)
        if req.url.path.endswith("/homework/queue"):
            return httpx.Response(200, json={"rows": [
                {"user_id": 7, "lesson_id": 100, "student_name": "Ana Example", "aggregate_state": "under_review"},
                {"user_id": 8, "lesson_id": 100, "student_name": "Bo Example", "aggregate_state": "approved"}]})
        if "/lessons/100/review" in req.url.path:
            return httpx.Response(200, json={"topics": [
                {"topic": {"id": 30702, "title": "Additional Cues", "lesson_title": "Module 1 Homework"},
                 "state": {"current": "under_review"},
                 "submission": {"id": 555, "payload": {"notes": "my cues"}, "attempt_number": 2, "submitted_at": "2026-12-16"},
                 "comments": [{"body": "Add breath cues", "is_student": False}]},
                {"topic": {"id": 30708, "title": "Alignment Reflections"}, "state": {"current": "approved"},
                 "submission": {"id": 556, "payload": {"notes": "done"}}, "comments": []}]})
        if req.url.path.endswith("/submissions/555/review"):
            return httpx.Response(200, json={"ok": True})
        return httpx.Response(404)
    return httpx.Client(base_url="https://lms.test/wp-json/shanti/v1", transport=httpx.MockTransport(handler))


def test_lms_reads_pending_topics_and_posts_note():
    calls = []
    lms = LmsClient(Settings(), http=_fake_lms(calls))
    subs = lms.pending_submissions()
    assert [x.id for x in subs] == [555]
    one = subs[0]
    assert one.topic == "Additional Cues" and one.attempt == 2 and one.student_first_name == "Ana"
    assert one.previous_thread == ["teacher: Add breath cues"]
    assert sum("/lessons/" in str(c.url) for c in calls) == 1  # approved rows are not opened
    lms.publish_review(555, "approved", "Lovely work", approved_by_owner=True)
    body = json.loads(calls[-1].content)
    assert body == {"decision": "approved", "note": "Lovely work"}


def test_card_shows_russian_translation_first():
    s = sub("reflection-approve.json")
    r = Review(verdict="approve", confidence="high", criteria=[], summary_for_owner="ок",
               reply_to_student="Lovely work.", reply_translation_ru="Прекрасная работа.")
    card = render_card(s, r)
    assert card.index("Прекрасная работа.") < card.index("Lovely work.")
