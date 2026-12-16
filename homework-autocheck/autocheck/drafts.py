"""Draft store: one JSON file per submission. Status: pending -> approved | edited | rejected -> published."""
import json
from datetime import datetime, timezone
from pathlib import Path

from .models import Audit, Review, Submission


def save_draft(folder: Path, sub: Submission, review: Review, audit: Audit | None = None) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    p = folder / f"{sub.id}.json"
    p.write_text(json.dumps({"submission": sub.model_dump(), "review": review.model_dump(),
                             "audit": audit.model_dump() if audit else None, "status": "pending",
                             "final_reply": review.reply_to_student,
                             "created_at": datetime.now(timezone.utc).isoformat()},
                            ensure_ascii=False, indent=2), encoding="utf-8")
    return p


def load_draft(folder: Path, sub_id: int) -> dict:
    return json.loads((folder / f"{sub_id}.json").read_text(encoding="utf-8"))


def set_status(folder: Path, sub_id: int, status: str, *, final_reply: str | None = None,
               verdict: str | None = None, audit: Audit | None = None, by: str = "owner") -> dict:
    d = load_draft(folder, sub_id)
    d["status"] = status
    if final_reply is not None:
        d["final_reply"] = final_reply
    if verdict is not None:
        d["review"]["verdict"] = verdict
    if audit is not None:
        d["audit"] = audit.model_dump()
    d.setdefault("history", []).append({"status": status, "by": by, "at": datetime.now(timezone.utc).isoformat()})
    (folder / f"{sub_id}.json").write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
    return d
