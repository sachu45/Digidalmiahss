"""Add shuffle_mode (exams) + question_order (exam_sessions) columns to any DB
that predates them. Usage: python scripts/migrate_shuffle.py [sqlite|postgres_url]"""
import os
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def sqlite_migrate(path: str) -> None:
    import sqlite3

    conn = sqlite3.connect(path)
    cur = conn.cursor()
    for table, col, typ in [
        ("exams", "shuffle_mode", "'VARCHAR(10) DEFAULT ''none'''"),
        ("exam_sessions", "question_order", "JSON"),
    ]:
        if col == "shuffle_mode":
            col, typ = "shuffle_mode", "VARCHAR(10) DEFAULT 'none'"
        cols = [r[1] for r in cur.execute(f"PRAGMA table_info({table})").fetchall()]
        if col not in cols:
            cur.execute(f"ALTER TABLE {table} ADD COLUMN {col} {typ}")
            print(f"sqlite: added {table}.{col}")
        else:
            print(f"sqlite: ok {table}.{col} exists")
    conn.commit()
    conn.close()


def postgres_migrate(url: str) -> None:
    import psycopg

    conn = psycopg.connect(url, connect_timeout=15)
    cur = conn.cursor()
    for table, col, typ in [("exams", "shuffle_mode", "varchar(10) DEFAULT 'none'"), ("exam_sessions", "question_order", "jsonb")]:
        cur.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_name = %s AND column_name = %s",
            (table, col),
        )
        if cur.fetchone():
            print(f"postgres: ok {table}.{col} exists")
        else:
            cur.execute(f'ALTER TABLE "{table}" ADD COLUMN {col} {typ}')
            print(f"postgres: added {table}.{col}")
    conn.commit()
    conn.close()


if __name__ == "__main__":
    here = Path(__file__).parent.parent / "backend" / "data" / "exam.db"
    sqlite_migrate(str(here))
    SUPABASE = os.environ.get(
        "SUPABASE_DB",
        "postgresql://postgres.xaimdtwotivvcidjjvsi:Sarrvesh%402007@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require",
    )
    postgres_migrate(SUPABASE)
    print("migration done")
