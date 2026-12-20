"""Vercel Python entrypoint for the FastAPI backend service.

Exposes the ASGI app at `api/index.py` so the platform's Python runtime can
mount `app.main:app`. All app routes already live under the public `/api`
prefix that `vercel.json` routes here.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import app  # noqa: E402,F401
