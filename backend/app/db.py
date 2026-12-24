from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import DATABASE_URL


def _engine_url(url: str) -> str:
    """Accept the URL exactly as Supabase shows it (postgres:// or
    postgresql://) and use the installed psycopg 3 driver."""
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            url = "postgresql+psycopg://" + url[len(prefix) :]
    local = "@localhost" in url or "@127.0.0.1" in url
    if "sslmode=" not in url and not local:
        url += ("&" if "?" in url else "?") + "sslmode=require"
    return url


if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False, "timeout": 30})
else:
    _url = _engine_url(DATABASE_URL)
    _connect_args: dict = {"connect_timeout": 10}
    if "+psycopg:" in _url:
        # Supabase's transaction pooler hands every transaction a different
        # server connection. psycopg would start using server-side prepared
        # statements after 5 executions, which then randomly fail there.
        _connect_args["prepare_threshold"] = None
    engine = create_engine(_url, pool_pre_ping=True, pool_recycle=280, connect_args=_connect_args)

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    from .migrations import ensure_schema

    ensure_schema()  # no-op after the first request of a process
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
