"""Independent pre-send audit of a draft reply (a second agent, separate from the grader).

The auditor sees the submission, the rubric, the style guide and the draft, but not the grader's reasoning.
It returns pass / fix / escalate_owner. Only 'pass' drafts can be published.
Rule checks always run; the Claude audit runs on top of them when online.
"""
import re
from pathlib import Path

from .config import FORBIDDEN_NAMES, SIGNATURE, Settings
from .models import Audit, AuditIssue, Review, Submission
from .sensitive import health_hits, is_crisis

AUDITOR_SYSTEM = """You are an independent auditor for homework feedback in an online 200-hour yoga teacher training.
Another agent graded the work and drafted a reply. You did not write it. Your job is to catch problems
before a human approves it. You never send anything.

Check, in this order:
1. Health: does the submission or thread touch the student's health, injury, pain, pregnancy, mental state,
   medication or a crisis? If yes, status must be "escalate_owner", and note_for_owner_ru explains in Russian
   what the student wrote, why it is sensitive, and what reply you would suggest.
2. Verdict: school policy is "approve with notes" when the work is complete but has mistakes, and "revision"
   only when a required part of the task is missing, the wrong task was submitted or the work is empty.
   Flag a revision that is only about mistakes, and an approval that skips a missing part. Do not invent requirements.
3. Facts: anything in the reply that contradicts the course material or yoga-teaching basics.
4. Medical advice: the reply must not diagnose, prescribe, or tell the student to practise through pain.
   Suggesting they check with a doctor or the teacher is fine.
5. Tone: matches the style guide (warm, specific praise, concrete notes, clear next step), and it reads like a human teacher.
6. Signature: only "Warmly, {signature}" or no sign-off. Never a person's name.
7. No mention of AI, models, rubrics, scores or criteria IDs.
8. No personal data beyond the student's first name (no emails, phones, other students' names).

Status: "pass" if nothing needs changing; "fix" if the reply or verdict must change (give suggested_reply);
"escalate_owner" for health topics or anything you are unsure a teacher should send.
If you give suggested_reply, also give suggested_reply_ru, its Russian translation for the owner.
Write issues and note_for_owner_ru in Russian, short and plain.
""".replace("{signature}", SIGNATURE)

AI_WORDS = re.compile(r"\b(AI|A\.I\.|artificial intelligence|language model|LLM|ChatGPT|Claude|GPT|rubric|criteri(a|on)|score)\b", re.I)
EMAIL_PHONE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d\s()-]{8,}\d")
MEDICAL_ADVICE = re.compile(r"\b(push through (the )?pain|ignore the pain|you (probably )?have (a|an)\b|take (ibuprofen|painkillers|medication)|diagnos)", re.I)


def audit_rules(sub: Submission, review: Review, reply: str | None = None) -> Audit:
    """Deterministic checks. These run on every draft and on every edit the owner makes."""
    reply = review.reply_to_student if reply is None else reply
    issues: list[AuditIssue] = []
    thread = "\n".join(sub.previous_thread)

    hits = health_hits(sub.text, thread)
    if hits or review.health_sensitive or review.verdict == "needs_owner":
        crisis = is_crisis(sub.text, thread)
        issues.append(AuditIssue(kind="health", detail_ru=("СРОЧНО: возможный кризис. " if crisis else "")
                                 + "Тема здоровья в работе или переписке" + (f" (слова: {', '.join(hits)})" if hits else "")
                                 + ". Решает владелец."))
    for name in FORBIDDEN_NAMES:
        if re.search(rf"\b{re.escape(name)}\b", reply, re.I):
            issues.append(AuditIssue(kind="signature", detail_ru=f"В ответе имя «{name}». Подпись только {SIGNATURE}."))
    if reply and re.search(r"(?im)^\s*(warmly|best|love|namaste|kind regards)\b", reply) and SIGNATURE not in reply:
        issues.append(AuditIssue(kind="signature", detail_ru=f"Подпись не «{SIGNATURE}»."))
    if AI_WORDS.search(reply or ""):
        issues.append(AuditIssue(kind="ai_mention", detail_ru="В ответе слова про ИИ/рубрику/баллы."))
    if EMAIL_PHONE.search(reply or ""):
        issues.append(AuditIssue(kind="personal_data", detail_ru="В ответе email или телефон."))
    if MEDICAL_ADVICE.search(reply or ""):
        issues.append(AuditIssue(kind="medical", detail_ru="В ответе похоже на медицинский совет."))
    missed = [c.id for c in review.criteria if not c.met]
    if review.verdict == "approve" and missed:
        issues.append(AuditIssue(kind="verdict", detail_ru=f"Вердикт «принять», но не выполнено: {', '.join(missed)}."))
    if review.verdict == "revision" and review.criteria and not missed:
        issues.append(AuditIssue(kind="verdict", detail_ru="На доработку, хотя все пункты отмечены как выполненные."))
    if review.verdict in ("approve", "approve_with_notes", "revision") and not (reply or "").strip():
        issues.append(AuditIssue(kind="other", detail_ru="Пустой ответ студенту."))

    if any(i.kind == "health" for i in issues):
        status = "escalate_owner"
    elif issues:
        status = "fix"
    else:
        status = "pass"
    return Audit(status=status, issues=issues, auditor="rules")


def merge(rules: Audit, model: Audit) -> Audit:
    """The stricter result wins: escalate_owner > fix > pass."""
    order = {"pass": 0, "fix": 1, "escalate_owner": 2}
    status = max(rules.status, model.status, key=order.get)
    return Audit(status=status, issues=rules.issues + model.issues, suggested_reply=model.suggested_reply,
                 note_for_owner_ru=model.note_for_owner_ru, auditor="rules+claude")


def build_audit_prompt(sub: Submission, rubric: dict, review: Review, style: str, context: str) -> str:
    crit = "\n".join(f"- [{c['id']}] {c['text']}" for c in rubric["criteria"])
    graded = "\n".join(f"- [{c.id}] met={c.met}: {c.note}" for c in review.criteria)
    thread = "\n".join(f"- {m}" for m in sub.previous_thread) or "(none)"
    return f"""<style_guide>
{style}
</style_guide>

<course_material>
{context or "(not provided)"}
</course_material>

<rubric topic="{rubric['topic']}">
Task: {rubric['task']}
Criteria:
{crit}
Approve if: {rubric.get('approve_if', '')}
</rubric>

<submission attempt="{sub.attempt}" student_first_name="{sub.student_first_name}">
<previous_thread>
{thread}
</previous_thread>
<text>
{sub.text}
</text>
</submission>

<draft verdict="{review.verdict}">
<criteria_as_graded>
{graded}
</criteria_as_graded>
<reply_to_student>
{review.reply_to_student}
</reply_to_student>
</draft>

Audit this draft."""


def audit_with_claude(sub: Submission, rubric: dict, review: Review, settings: Settings) -> Audit:
    import anthropic
    from .grader import course_context

    rules = audit_rules(sub, review)
    style = Path(settings.style_file).read_text(encoding="utf-8")
    prompt = build_audit_prompt(sub, rubric, review, style, course_context(settings, rubric))
    client = anthropic.Anthropic()
    response = client.beta.messages.parse(
        model=settings.audit_model,
        max_tokens=8000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": settings.audit_effort},
        system=AUDITOR_SYSTEM,
        messages=[{"role": "user", "content": prompt}],
        output_format=Audit,
    )
    if response.stop_reason == "refusal" or response.parsed_output is None:
        model = Audit(status="escalate_owner", issues=[AuditIssue(kind="other", detail_ru="Аудитор не смог проверить черновик.")],
                      auditor="claude")
    else:
        model = response.parsed_output
        model.auditor = "claude"
    return merge(rules, model)
