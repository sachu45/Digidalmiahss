"""Central configuration. All values come from environment variables with safe
defaults so the app runs out of the box for the local testing build."""
import os
import secrets
from pathlib import Path

# Minimal .env loader (KEY=VALUE lines) so runtime URLs like DATABASE_URL can
# be stored in backend/.env (git-ignored) without extra dependencies.
_BASE_ENV = Path(__file__).resolve().parent.parent / ".env"
if _BASE_ENV.exists():
    for _line in _BASE_ENV.read_text(encoding="utf-8", errors="ignore").splitlines():
        _line = _line.strip()
        if _line and not _line.startswith("#") and "=" in _line:
            _k, _, _v = _line.partition("=")
            os.environ.setdefault(_k.strip(), _v.strip().strip('"'))

BASE_DIR = Path(__file__).resolve().parent.parent


def env(name: str, default: str = "") -> str:
    v = os.environ.get(name)
    return v if v not in (None, "") else default


# Serverless platforms (Vercel) mount /var/task read-only — use /tmp there.
_ON_SERVERLESS = bool(env("VERCEL")) or not os.access(str(BASE_DIR), os.W_OK)
# Compare the string, not the Path: Path("") is "." and therefore never empty.
_data_dir = env("MCQ_DATA_DIR")
if _data_dir and _data_dir != "data":
    DATA_DIR = Path(_data_dir)
else:
    DATA_DIR = Path("/tmp/mcq-data") if _ON_SERVERLESS else BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR = DATA_DIR / "uploads"
try:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
except OSError:
    UPLOAD_DIR = Path("/tmp/mcq-uploads")
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


DATABASE_URL = env("DATABASE_URL", f"sqlite:///{(DATA_DIR / 'exam.db').as_posix()}")


def _load_or_create_secret() -> str:
    p = DATA_DIR / "secret_key"
    if p.exists():
        try:
            s = p.read_text(encoding="utf-8").strip()
            if s:
                return s
        except OSError:
            pass
    s = secrets.token_hex(32)
    try:
        p.write_text(s, encoding="utf-8")
    except OSError:
        pass
    return s


# Admin auth
SECRET_KEY = env("SECRET_KEY", _load_or_create_secret())
ADMIN_USERNAME = env("ADMIN_USERNAME", "admin")
# "admin123" exists only for local development; a hosted instance without
# ADMIN_PASSWORD (and without credentials saved in its database) refuses logins.
ADMIN_PASSWORD = env("ADMIN_PASSWORD", "" if _ON_SERVERLESS else "admin123")
ADMIN_TOKEN_TTL_HOURS = int(env("ADMIN_TOKEN_TTL_HOURS", "12") or "12")

# Ollama / AI provider (all AI calls happen server-side only)
OLLAMA_BASE_URL = env("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = env("OLLAMA_MODEL", "llama3.2")
OLLAMA_VISION_MODEL = env("OLLAMA_VISION_MODEL", "llava")
OLLAMA_API_KEY = env("OLLAMA_API_KEY", "")  # only needed for remote/proxied endpoints
OLLAMA_TIMEOUT_SECONDS = int(env("OLLAMA_TIMEOUT_SECONDS", "120") or "120")

# AI budget guardrails (USD). Local inference is logged; PAID (remote/keyed)
# providers are hard-blocked once estimated spend reaches the limit.
AI_BUDGET_LIMIT_USD = float(env("AI_BUDGET_LIMIT_USD", "5.0") or "5.0")
OLLAMA_INPUT_COST_PER_1K = float(env("OLLAMA_INPUT_COST_PER_1K", "0") or "0")
OLLAMA_OUTPUT_COST_PER_1K = float(env("OLLAMA_OUTPUT_COST_PER_1K", "0") or "0")
INFRA_COST_PER_1K = float(env("INFRA_COST_PER_1K", "0") or "0")

# Uploads
MAX_UPLOAD_MB = int(env("MAX_UPLOAD_MB", "20") or "20")
if env("VERCEL"):  # Vercel rejects request bodies above 4.5 MB before we see them
    MAX_UPLOAD_MB = min(MAX_UPLOAD_MB, 4)
UPLOAD_BATCH_SIZE = max(1, int(env("UPLOAD_BATCH_SIZE", "100") or "100"))  # questions per INSERT
ALLOWED_PAPER_EXT = {".xlsx", ".csv", ".pdf", ".docx", ".png", ".jpg", ".jpeg", ".txt"}
ALLOWED_KEY_EXT = {".pdf", ".docx", ".txt", ".csv"}

CORS_ORIGINS = env("CORS_ORIGINS", "*")
FRONTEND_DIST = BASE_DIR.parent / "frontend" / "dist"
