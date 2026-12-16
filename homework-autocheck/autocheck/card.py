"""Approval card shown to the owner before anything reaches the student (Russian UI)."""
from .models import Audit, Review, Submission

VERDICT_RU = {"approve": "Принять", "approve_with_notes": "Принять с замечаниями",
              "revision": "На доработку", "needs_teacher": "Отдать учителю",
              "needs_owner": "Тема здоровья: решает владелец"}
CONF_RU = {"high": "высокая", "medium": "средняя", "low": "низкая"}
AUDIT_RU = {"pass": "пройден", "fix": "нужна правка", "escalate_owner": "к владельцу"}


def render_card(sub: Submission, review: Review, audit: Audit | None = None) -> str:
    missed = [c for c in review.criteria if not c.met]
    lines = [
        f"**Домашка #{sub.id} · {sub.lesson or ''} / {sub.topic} · попытка {sub.attempt}**",
        f"Сдано: {sub.submitted_at or '—'}",
        f"Кратко: {review.summary_for_owner}",
        f"Вердикт агента: **{VERDICT_RU[review.verdict]}** · уверенность: {CONF_RU[review.confidence]}",
    ]
    if review.health_sensitive:
        lines.append("⚠️ Здоровье: " + (review.owner_explanation_ru or "есть тема здоровья, прочитайте работу."))
    if missed:
        lines.append("Не выполнено: " + "; ".join(f"{c.id} ({c.note})" for c in missed))
    if review.reasons_needs_teacher:
        lines.append("Почему учителю: " + review.reasons_needs_teacher)
    if audit:
        lines.append(f"Аудит перед отправкой: **{AUDIT_RU[audit.status]}**")
        lines += [f"- {i.detail_ru}" for i in audit.issues]
        if audit.note_for_owner_ru:
            lines.append("Аудитор: " + audit.note_for_owner_ru)
    q = lambda t: "\n".join("> " + l for l in t.splitlines())
    if review.submission_translation_ru:
        lines += ["Работа студента (перевод):", q(review.submission_translation_ru)]
    if review.reply_to_student:
        if review.reply_translation_ru:
            lines += ["Ответ студенту (перевод для вас):", q(review.reply_translation_ru)]
        lines += ["Что уйдёт студенту (английский):", q(review.reply_to_student)]
    if audit and audit.suggested_reply:
        if audit.suggested_reply_ru:
            lines += ["Вариант аудитора (перевод):", q(audit.suggested_reply_ru)]
        lines += ["Вариант аудитора (английский):", q(audit.suggested_reply)]
    if review.verdict == "approve" or review.verdict == "approve_with_notes":
        lines.append("После «Принять» LMS сама откроет следующий модуль, когда приняты все задания модуля.")
    lines.append("Действия: Отправить как есть · Исправить текст · Поменять вердикт · Отдать учителю")
    return "\n".join(lines)
