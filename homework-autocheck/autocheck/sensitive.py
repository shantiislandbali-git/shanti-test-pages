"""Health-sensitive detection. Anything that touches a student's health goes to the owner, never straight to the student.

This keyword screen runs before and after the model, so a model mistake cannot skip the owner.
It errs on the side of escalating: a false alarm costs the owner one look.
"""
import re

HEALTH_PATTERNS = [
    r"injur", r"\bpain\b", r"painful", r"\bhurt", r"surgery", r"operation", r"fractur", r"hernia", r"sciatica",
    r"scoliosis", r"arthritis", r"osteopor", r"blood pressure", r"hypertension", r"heart (condition|problem|disease)",
    r"pregnan", r"postpartum", r"miscarri", r"period pain", r"menstrua", r"endometrio",
    r"depress", r"anxiety", r"panic attack", r"trauma", r"ptsd", r"burn ?out", r"eating disorder", r"anorexi", r"bulimi",
    r"suicid", r"self[- ]harm", r"kill myself", r"medication", r"\bmeds\b", r"diagnos", r"chronic", r"cancer",
    r"epilep", r"diabet", r"migraine", r"concussion", r"doctor", r"physio", r"therapist",
]
_health = "(?:" + "|".join(HEALTH_PATTERNS) + ")"
# Trainees write about injuries in general ("ask students about injuries"). We look for the student's OWN
# health: a first-person word shortly before the health word, in the same sentence.
_rx = re.compile(r"\b(?:I|I'm|I've|I'd|I am|I have|I had|my|me|myself)\b[^.!?\n]{0,40}?(" + _health + ")", re.IGNORECASE)

# Crisis words: the owner must see these first and fast.
CRISIS = re.compile(r"suicid|self[- ]harm|kill myself|want to die|end my life", re.IGNORECASE)


def health_hits(*texts: str) -> list[str]:
    found: list[str] = []
    for t in texts:
        for m in _rx.finditer(t or ""):
            w = m.group(1).lower()
            if w not in found:
                found.append(w)
        for m in CRISIS.finditer(t or ""):
            w = m.group(0).lower()
            if w not in found:
                found.append(w)
    return found


def is_crisis(*texts: str) -> bool:
    """Crisis words count in any person: the owner sees them first."""
    return any(CRISIS.search(t or "") for t in texts)
