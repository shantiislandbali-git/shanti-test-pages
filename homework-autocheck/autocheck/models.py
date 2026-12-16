from typing import Literal
from pydantic import BaseModel, Field


class Submission(BaseModel):
    id: int
    topic: str
    lesson: str = ""
    lesson_id: int = 0
    topic_id: int = 0
    student_id: int = 0
    attempt: int = 1
    student_first_name: str = ""
    submitted_at: str = ""
    text: str
    links: list[str] = []
    previous_thread: list[str] = Field(default_factory=list, description="Earlier messages under this homework, oldest first")


class CriterionResult(BaseModel):
    id: str
    met: bool
    note: str


Verdict = Literal["approve", "approve_with_notes", "revision", "needs_teacher", "needs_owner"]


class Review(BaseModel):
    verdict: Verdict
    confidence: Literal["high", "medium", "low"]
    criteria: list[CriterionResult]
    summary_for_owner: str = Field(description="2-3 lines in Russian for the owner: what was submitted, what is missing")
    reply_to_student: str = Field(description="Reply in English, in the teacher's voice")
    submission_translation_ru: str = Field("", description="Russian translation of the student's work, for the owner only")
    reply_translation_ru: str = Field("", description="Faithful Russian translation of reply_to_student, for the owner only; pose names stay as they are")
    reasons_needs_teacher: str = ""
    health_sensitive: bool = Field(False, description="True if the work or thread touches the student's health, injury, pregnancy, mental state or medication")
    owner_explanation_ru: str = Field("", description="If health_sensitive: in Russian, what the student wrote, why it is sensitive, what the options are and which one you recommend")


class AuditIssue(BaseModel):
    kind: Literal["verdict", "facts", "tone", "signature", "ai_mention", "medical", "personal_data", "health", "other"]
    detail_ru: str


class Audit(BaseModel):
    """Independent pre-send check of a draft. Only 'pass' can be published."""
    status: Literal["pass", "fix", "escalate_owner"]
    issues: list[AuditIssue] = []
    suggested_reply: str = Field("", description="Corrected reply in English if status is fix; empty otherwise")
    suggested_reply_ru: str = Field("", description="Russian translation of suggested_reply, for the owner only")
    note_for_owner_ru: str = Field("", description="1-3 lines in Russian for the owner")
    auditor: str = "offline"
