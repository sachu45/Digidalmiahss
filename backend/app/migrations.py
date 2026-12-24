"""Additive, idempotent schema upkeep, run once per process before first use.

Only ever ADDS columns and switches Row Level Security on; it never drops,
rewrites or deletes anything, so an older deployment keeps working against the
upgraded database."""
import logging
import threading

from sqlalchemy import text

from .db import Base, SessionLocal, engine
from .settings import seed_defaults

log = logging.getLogger("uvicorn.error")

_COLUMNS = [
    ("exams", "shuffle_mode", "VARCHAR(10) NOT NULL DEFAULT 'none'"),
    ("exams", "content_version", "INTEGER NOT NULL DEFAULT 1"),
    ("exam_sessions", "question_order", "JSON"),
    ("questions", "explanation", "TEXT NOT NULL DEFAULT ''"),
]
_lock = threading.Lock()
_ready = False


def _postgres(conn) -> None:
    conn.execute(text("SET LOCAL lock_timeout = '5s'"))
    have = {
        tuple(r)
        for r in conn.execute(
            text("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()")
        )
    }
    for table, column, ddl in _COLUMNS:
        if (table, column) not in have:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {ddl}"))
            log.info("migration: added %s.%s", table, column)
    # Supabase publishes the public schema over its REST API. This app talks to
    # Postgres directly as the table owner (which RLS does not restrict), so
    # enabling RLS with no policies closes that side door and changes nothing here.
    for (table,) in conn.execute(
        text(
            "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = current_schema() AND c.relkind = 'r' AND NOT c.relrowsecurity "
            "AND c.relname = ANY(:names) AND pg_get_userbyid(c.relowner) = current_user"
        ),
        {"names": list(Base.metadata.tables)},
    ).all():
        conn.execute(text(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY"))
        log.info("migration: row level security enabled on %s", table)


def _sqlite(conn) -> None:
    for table, column, ddl in _COLUMNS:
        if column not in {r[1] for r in conn.execute(text(f"PRAGMA table_info({table})"))}:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))


def ensure_schema() -> None:
    global _ready
    if _ready:
        return
    with _lock:
        if _ready:
            return
        with engine.begin() as conn:
            if engine.dialect.name == "postgresql":
                conn.execute(text("SELECT pg_advisory_xact_lock(724002)"))  # parallel cold starts
                Base.metadata.create_all(bind=conn)
                _postgres(conn)
            else:
                Base.metadata.create_all(bind=conn)
                _sqlite(conn)
        with SessionLocal() as db:
            seed_defaults(db)
        _ready = True
