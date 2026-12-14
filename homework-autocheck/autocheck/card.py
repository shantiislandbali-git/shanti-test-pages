"""Approval card shown to the owner before anything reaches the student (Russian UI)."""
from .models import Review, Submission

VERDICT_RU = {"approve": "Принять", "approve_with_notes": "Принять с замечаниями",
              "revision": "На доработку", "needs_teacher": "Отдать учителю"}
CONF_RU = {"high": "высокая", "medium": "средняя", "low": "низкая"}


def render_card(sub: Submission, review: Review) -> str:
    missed = [c for c in review.criteria if not c.met]
    lines = [
        f"**Домашка #{sub.id} · {sub.lesson or ''} / {sub.topic} · попытка {sub.attempt}**",
        f"Сдано: {sub.submitted_at or '—'}",
        f"Кратко: {review.summary_for_owner}",
        f"Вердикт агента: **{VERDICT_RU[review.verdict]}** · уверенность: {CONF_RU[review.confidence]}",
    ]
    if missed:
        lines.append("Не выполнено: " + "; ".join(f"{c.id} ({c.note})" for c in missed))
    if review.reasons_needs_teacher:
        lines.append("Почему учителю: " + review.reasons_needs_teacher)
    if review.reply_to_student:
        quoted = "\n".join("> " + l for l in review.reply_to_student.splitlines())
        lines += ["Черновик ответа студенту:", quoted]
    lines.append("Действия: Отправить как есть · Исправить текст · Поменять вердикт · Отдать учителю")
    return "\n".join(lines)
