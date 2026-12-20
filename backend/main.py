"""Canonical FastAPI application (used by Vercel's Python runtime and uvicorn).

All app assembly lives here; `app/main.py` is a backwards-compatible re-export."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import CORS_ORIGINS, FRONTEND_DIST
from app.db import Base, SessionLocal, engine
from app.routers import admin, public
from app.settings import seed_defaults


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_defaults(db)
    finally:
        db.close()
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


# Serve the built frontend (single-port deployment). In dev, Vite proxies /api.
if FRONTEND_DIST.exists() and (FRONTEND_DIST / "index.html").exists():
    import re
    import os as _os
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
