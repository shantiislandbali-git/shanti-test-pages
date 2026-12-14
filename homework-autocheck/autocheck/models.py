from typing import Literal
from pydantic import BaseModel, Field


class Submission(BaseModel):
    id: int
    topic: str
    lesson: str = ""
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


class Review(BaseModel):
    verdict: Literal["approve", "approve_with_notes", "revision", "needs_teacher"]
    confidence: Literal["high", "medium", "low"]
    criteria: list[CriterionResult]
    summary_for_owner: str = Field(description="2-3 lines in Russian for the owner: what was submitted, what is missing")
    reply_to_student: str = Field(description="Reply in English, in the teacher's voice")
    reasons_needs_teacher: str = ""
