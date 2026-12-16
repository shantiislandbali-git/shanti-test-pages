"""Settings from environment variables (see .env.example). Nothing secret lives in the repo."""
import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SIGNATURE = "Shanti Island Teacher Support"
FORBIDDEN_NAMES = [n.strip() for n in os.environ.get("FORBIDDEN_SIGNATURE_NAMES", "").split(",") if n.strip()]


@dataclass
class Settings:
    wp_base_url: str = os.environ.get("WP_BASE_URL", "")          # e.g. https://lms.example.com
    wp_user: str = os.environ.get("WP_USER", "")                  # read-only reviewer account
    wp_app_password: str = os.environ.get("WP_APP_PASSWORD", "")  # WordPress application password
    model: str = os.environ.get("AUTOCHECK_MODEL", "claude-opus-5-5")
    effort: str = os.environ.get("AUTOCHECK_EFFORT", "high")
    audit_model: str = os.environ.get("AUDIT_MODEL", "claude-opus-5-5")   # separate call, separate prompt
    audit_effort: str = os.environ.get("AUDIT_EFFORT", "high")
    rubrics_dir: Path = Path(os.environ.get("RUBRICS_DIR", ROOT / "rubrics"))
    style_file: Path = Path(os.environ.get("STYLE_FILE", ROOT / "style" / "teacher-voice.example.md"))
    course_texts_dir: Path | None = Path(os.environ["COURSE_TEXTS_DIR"]) if os.environ.get("COURSE_TEXTS_DIR") else None
    drafts_dir: Path = Path(os.environ.get("DRAFTS_DIR", ROOT / "drafts"))
