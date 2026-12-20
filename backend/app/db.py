from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import DATABASE_URL

if DATABASE_URL.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
    engine = create_engine(DATABASE_URL, connect_args=connect_args, future=True)
else:
    url = DATABASE_URL
    # Supabase/Vercel Postgres often hand out "postgres://..." — SQLAlchemy (psycopg2) needs postgresql://
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql://", 1)
    url = url.replace("postgres+psycopg2://", "postgresql+psycopg2://") if url.startswith("postgres+psycopg2") else url
    if url.startswith("postgresql:") and "sslmode=" not in url:
        url += ("&" if "?" in url else "?") + "sslmode=require"
    # Serverless-friendly (Supabase transaction pooler): pre-ping + short recycle
    engine = create_engine(
        url,
        future=True,
        pool_pre_ping=True,
        pool_recycle=280,
        connect_args={"connect_timeout": 10},
    )

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
