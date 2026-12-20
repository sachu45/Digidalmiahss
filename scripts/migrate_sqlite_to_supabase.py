"""One-time migration: copy all rows from local SQLite to Supabase PostgreSQL,
preserving IDs, then reset Postgres sequences. Chunked multi-row inserts for speed."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
os.environ["DATABASE_URL"] = "postgresql://postgres:Sarrvesh%402007@db.xaimdtwotivvcidjjvsi.supabase.co:5432/postgres"

import sqlite3
from pathlib import Path

import app.config  # loads backend/.env
from sqlalchemy import text

from app.db import Base, engine

Base.metadata.create_all(bind=engine)

SQLITE = Path(__file__).parent.parent / "backend" / "data" / "exam.db"
ORDER = [
    "settings",
    "exams",
    "questions",
    "question_options",
    "answer_key_entries",
    "exam_sessions",
    "student_answers",
    "student_reports",
    "ai_usage_logs",
]
CHUNK = 250

src = sqlite3.connect(str(SQLITE))
src.row_factory = sqlite3.Row

BOOL_COLS = {
    ("question_options", "is_correct"),
    ("exam_sessions", "auto_submitted"),
    ("student_answers", "marked"),
}
JSONCAST = {"strong_topics": " ::json", "weak_topics": " ::json"}

tot = 0
with engine.begin() as tx:
    for table in ORDER:
        cols = [r[1] for r in src.execute(f"PRAGMA table_info({table})").fetchall()]
        rows = [dict(r) for r in src.execute(f"SELECT * FROM {table}").fetchall()]
        if not rows or not cols:
            print(f"- {table}: 0 rows (skipped)")
            continue
        col_list = ", ".join(f'"{c}"' for c in cols)
        tx.execute(text(f'DELETE FROM "{table}"'))

        for start in range(0, len(rows), CHUNK):
            batch = rows[start : start + CHUNK]
            values_sql = []
            params = {}
            for i, row in enumerate(batch):
                names = []
                for c in cols:
                    v = row[c]
                    if isinstance(v, float) and v != v:
                        v = None
                    elif (table, c) in BOOL_COLS and isinstance(v, int):
                        v = bool(v)
                    pname = f"p{i}_{c}"
                    params[pname] = v
                    names.append(f":{pname}{JSONCAST.get(c, '')}")
                values_sql.append("(" + ", ".join(names) + ")")
            sql = f'INSERT INTO "{table}" ({col_list}) VALUES {", ".join(values_sql)} ON CONFLICT DO NOTHING'
            tx.execute(text(sql), params)

        if "id" in cols:
            max_id = src.execute(f"SELECT COALESCE(MAX(id), 1) FROM {table}").fetchone()[0]
            tx.execute(text(f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), {int(max_id)}, true)"))
            seq_info = f", sequence -> {max_id}"
        else:
            seq_info = ""
        print(f"- {table}: {len(rows)} rows migrated{seq_info}")
        tot += len(rows)
print(f"MIGRATION COMPLETE: {tot} rows")
