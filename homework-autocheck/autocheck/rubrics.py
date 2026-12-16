import re
from pathlib import Path
import yaml


def _key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def load_rubrics(folder: Path) -> dict[str, dict]:
    out = {}
    for f in sorted(Path(folder).glob("*.yaml")):
        r = yaml.safe_load(f.read_text(encoding="utf-8"))
        out[_key(r["topic"])] = r
    return out


def rubric_for(rubrics: dict[str, dict], topic: str) -> dict | None:
    return rubrics.get(_key(topic))
