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
    set_status(folder, 9001, "approved")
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
