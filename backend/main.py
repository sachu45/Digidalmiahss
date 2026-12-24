"""Canonical FastAPI application (used by Vercel's Python runtime and uvicorn).

All app assembly lives here; `app/main.py` is a backwards-compatible re-export."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.config import CORS_ORIGINS, FRONTEND_DIST
from app.db import engine
from app.migrations import ensure_schema
from app.routers import admin, public


log = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_schema()
    yield


app = FastAPI(
    title="AI-Powered MCQ Examination Platform",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in CORS_ORIGINS.split(",")] if CORS_ORIGINS != "*" else ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(public.router)
app.include_router(admin.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/health/db")
def health_db():
    """Is the database reachable? Reveals nothing about it."""
    try:
        ensure_schema()
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        log.exception("database health check failed")
        return JSONResponse({"status": "error", "database": "unreachable"}, status_code=503)
    return {"status": "ok", "database": engine.dialect.name}


# Serve the built frontend (single-port deployment). In dev, Vite proxies /api.
if FRONTEND_DIST.exists() and (FRONTEND_DIST / "index.html").exists():
    from fastapi.responses import FileResponse, HTMLResponse

    _DIST = FRONTEND_DIST

    @app.get("/", include_in_schema=False)
    async def spa_root():
        return FileResponse(_DIST / "index.html")

    @app.get("/{spa_path:path}", include_in_schema=False)
    async def spa_fallback(spa_path: str):
        candidate = _DIST / spa_path
        if candidate.is_file() and ".." not in spa_path:
            return FileResponse(candidate)
        return HTMLResponse((_DIST / "index.html").read_text(encoding="utf-8"))
