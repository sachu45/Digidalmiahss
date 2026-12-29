"""Vercel entrypoint for the FastAPI backend (classic layout).

Serves the API under /api/* — the rewrite maps /api/(.*) to this function, and
the app's routes already live under /api (no prefix change needed)."""
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(_HERE)
_BACKEND = os.path.join(_ROOT, "backend")
for _p in (_HERE, _BACKEND):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from app.main import app  # noqa: E402,F401
