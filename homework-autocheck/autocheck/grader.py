"""Grade one submission against its rubric and draft a reply in the teacher's voice."""
import re
from pathlib import Path

from .config import FORBIDDEN_NAMES, SIGNATURE, Settings
from .models import CriterionResult, Review, Submission
from .sensitive import health_hits

SYSTEM = """You review homework for an online 200-hour yoga teacher training.
You draft feedback that a human will check before it is sent. You never send anything yourself.

Rules:
- Judge only against the rubric and the course material provided. If unsure, lower your confidence.
- Verdict policy (school owner, 16.12): mistakes in otherwise complete work -> "approve_with_notes",
  with the fixes in the reply. Choose "revision" only when a required part of the task is missing
  (a whole sequence, the second half of a reflection, the wrong task submitted) or the work is empty.
- Choose verdict "needs_owner" and set health_sensitive=true when the work or thread touches the student's
  health: injury, pain, surgery, pregnancy, mental state, medication, a diagnosis or a crisis.
  Then write owner_explanation_ru in Russian: what the student wrote, why it is sensitive, 2-3 options
  and which one you recommend. Still draft reply_to_student, without any medical advice.
- Choose verdict "needs_teacher" when: files or links must be opened, the work is off-topic,
  it is a complaint, or you cannot judge it.
- Write reply_to_student in English, in the teacher voice described in the style guide:
  open with a one-line verdict, give specific praise, then concrete notes with example wording,
  and a "Next step" if a revision is needed. Keep it about as long as the style guide says.
- Never sign with a person's name. If you add a sign-off, use exactly: "Warmly, {signature}".
- Do not mention AI, rubrics, scores or criteria IDs in the reply.
- summary_for_owner is 2-3 short lines in Russian for the school owner.
- submission_translation_ru is a faithful Russian translation of the student's text for the owner.
- reply_translation_ru is a faithful Russian translation of reply_to_student for the owner (pose names as is).
  The student always gets the English reply.
""".replace("{signature}", SIGNATURE)


def enforce_signature(reply: str) -> str:
    """Replace any sign-off with a forbidden personal name by the team signature."""
    for name in FORBIDDEN_NAMES:
        reply = re.sub(rf"(?im)^(\s*(warmly|best|love|namaste|with love|kind regards)?,?\s*\n?\s*){re.escape(name)}\s*$",
                       lambda m: (m.group(1) or "") + SIGNATURE, reply)
        reply = re.sub(rf"(?i)\b(warmly|best|namaste),\s*{re.escape(name)}\b", rf"\1, {SIGNATURE}", reply)
    return reply


def course_context(settings: Settings, rubric: dict, max_chars: int = 40000) -> str:
    """Optional: lesson notes from a local folder (kept out of the public repo)."""
    d = settings.course_texts_dir
    if not d or not d.exists():
        return ""
    words = [w.lower() for w in re.findall(r"[A-Za-z]{5,}", rubric["topic"] + " " + rubric["task"])]
    scored = []
    for f in d.rglob("*.md"):
        t = f.read_text(encoding="utf-8", errors="ignore")
        score = sum(t.lower().count(w) for w in words)
        if score:
            scored.append((score, f.name, t))
    scored.sort(reverse=True)
    out, total = [], 0
    for _, name, t in scored[:3]:
        chunk = t[: max_chars // 3]
        out.append(f"### {name}\n{chunk}")
        total += len(chunk)
    return "\n\n".join(out)


def build_prompt(sub: Submission, rubric: dict, style: str, context: str) -> str:
    crit = "\n".join(f"- [{c['id']}] (weight {c.get('weight', 1)}) {c['text']}" for c in rubric["criteria"])
    thread = "\n".join(f"- {m}" for m in sub.previous_thread) or "(none)"
    links = ", ".join(sub.links) or "(none)"
    return f"""<style_guide>
{style}
</style_guide>

<course_material>
{context or "(not provided)"}
</course_material>

<rubric topic="{rubric['topic']}" module="{rubric.get('module', '')}">
Task: {rubric['task']}
Criteria:
{crit}
Approve if: {rubric.get('approve_if', '')}
</rubric>

<submission id="{sub.id}" attempt="{sub.attempt}" student_first_name="{sub.student_first_name}">
<previous_thread>
{thread}
</previous_thread>
<links>{links}</links>
<text>
{sub.text}
</text>
</submission>

Review the submission. Return one result per rubric criterion, a verdict, your confidence,
a Russian summary for the owner and the draft reply to the student."""


def grade_with_claude(sub: Submission, rubric: dict, settings: Settings) -> Review:
    import anthropic  # imported here so offline mode works without the SDK configured

    style = Path(settings.style_file).read_text(encoding="utf-8")
    prompt = build_prompt(sub, rubric, style, course_context(settings, rubric))
    client = anthropic.Anthropic()  # ANTHROPIC_API_KEY or `ant auth login`
    response = client.beta.messages.parse(
        model=settings.model,
        max_tokens=16000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",  # if the model declines, the API retries on a fallback model
        output_config={"effort": settings.effort},
        system=SYSTEM,
        messages=[{"role": "user", "content": prompt}],
        output_format=Review,
    )
    if response.stop_reason == "refusal" or response.parsed_output is None:
        return Review(verdict="needs_teacher", confidence="low", criteria=[],
                      summary_for_owner="Модель не смогла проверить эту работу, нужен учитель.",
                      reply_to_student="", reasons_needs_teacher=f"stop_reason={response.stop_reason}")
    review = response.parsed_output
    review.reply_to_student = enforce_signature(review.reply_to_student)
    return force_owner_on_health(sub, review)


def force_owner_on_health(sub: Submission, review: Review) -> Review:
    """Keyword screen on top of the model: health topics always go to the owner."""
    hits = health_hits(sub.text, "\n".join(sub.previous_thread))
    if hits or review.health_sensitive:
        review.health_sensitive = True
        review.verdict = "needs_owner"
        if not review.owner_explanation_ru:
            review.owner_explanation_ru = (f"В работе или переписке есть тема здоровья (слова: {', '.join(hits)}). "
                                           "Прочитайте текст студента и решите, что ответить. Медицинских советов бот не даёт.")
    return review


def grade_offline(sub: Submission, rubric: dict) -> Review:
    """Rule-based fallback for demos without an API key: keyword checks only, always low confidence."""
    text = sub.text.lower()
    results = []
    for c in rubric["criteria"]:
        pats = c.get("must_mention")
        if pats:
            missing = [p for p in pats if not re.search(p, text)]
            results.append(CriterionResult(id=c["id"], met=not missing,
                                           note="ok" if not missing else c["text"]))
        else:
            results.append(CriterionResult(id=c["id"], met=True, note="not checked offline"))
    if rubric.get("human_only") or sub.links:
        verdict, reply = "needs_teacher", ""
    elif all(r.met for r in results):
        verdict = "approve_with_notes"
        reply = "Thank you. This is a solid submission, and the structure is clear.\n\nWell done, and keep going!"
    else:
        verdict = "revision"
        gaps = "\n".join("- " + r.note for r in results if not r.met)
        reply = ("Thank you. A good start. A few things to work on:\n\n"
                 f"{gaps}\n\nNext step: please add these and resubmit.\n\nWarmly, {SIGNATURE}")
    review = Review(verdict=verdict, confidence="low", criteria=results,
                    summary_for_owner="Офлайн-проверка по ключевым словам (демо без ИИ).",
                    reply_to_student=enforce_signature(reply))
    return force_owner_on_health(sub, review)
