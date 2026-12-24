"""Key/value application settings stored in the DB (overrides env defaults).
Kept simple so PostgreSQL can replace SQLite later without touching callers."""
from sqlalchemy.orm import Session

from .models import Setting

# Admin credentials are deliberately absent: they come from ADMIN_USERNAME /
# ADMIN_PASSWORD, or from the database once changed on the login page.
DEFAULTS = {
    "duration_default": "30",
    "marks_per_question": "1",
    "ai_enabled": "true",
    "ai_budget_limit": "5.0",
    "ollama_base_url": "",
    "ollama_model": "",
    "ollama_api_key": "",
    "input_cost_per_1k": "0.001",
    "output_cost_per_1k": "0.003",
    "infra_cost_per_1k": "0",
}

# keys an admin is allowed to set from the config page
EDITABLE = {
    "duration_default": int,
    "marks_per_question": float,
    "ai_budget_limit": float,
    "ai_enabled": None,
    "ollama_base_url": str,
    "ollama_model": str,
    "ollama_api_key": str,
    "input_cost_per_1k": float,
    "output_cost_per_1k": float,
    "infra_cost_per_1k": float,
}


def get_setting(db: Session, key: str) -> str:
    row = db.get(Setting, key)
    return row.value if row else DEFAULTS.get(key, "")


def set_setting(db: Session, key: str, value: str) -> None:
    row = db.get(Setting, key)
    if row:
        row.value = value
    else:
        db.add(Setting(key=key, value=value))


def get_int(db: Session, key: str, fallback: int = 0) -> int:
    try:
        return int(get_setting(db, key) or fallback)
    except (TypeError, ValueError):
        return fallback


def get_float(db: Session, key: str, fallback: float = 0.0) -> float:
    try:
        return float(get_setting(db, key) or fallback)
    except (TypeError, ValueError):
        return fallback


def get_bool(db: Session, key: str, fallback: bool = False) -> bool:
    v = get_setting(db, key).strip().lower()
    if not v:
        return fallback
    return v in {"1", "true", "yes", "on"}


def seed_defaults(db: Session) -> None:
    present = {key for (key,) in db.query(Setting.key).all()}
    missing = {k: v for k, v in DEFAULTS.items() if k not in present}
    for key, value in missing.items():
        db.add(Setting(key=key, value=value))
    if missing:
        db.commit()
