"""Backwards-compatible module: the canonical FastAPI app now lives in main.py
at the backend root (required by Vercel's Python entrypoint detection)."""
from fastapi import FastAPI

from main import app

_ = FastAPI  # keep the fastapi import for ASGI detection tooling

__all__ = ["app"]
