"""Add standard/section columns to existing DBs without losing data."""
import sqlite3
from pathlib import Path

DB = Path(__file__).parent.parent / "backend" / "data" / "exam.db"

conn = sqlite3.connect(str(DB))
cur = conn.cursor()
for table, column in [
    ("exam_sessions", "standard"),
    ("exam_sessions", "section"),
    ("student_reports", "standard"),
    ("student_reports", "section"),
]:
    cols = [r[1] for r in cur.execute(f"PRAGMA table_info({table})").fetchall()]
    if column not in cols:
        cur.execute(f"ALTER TABLE {table} ADD COLUMN {column} VARCHAR(10) DEFAULT ''")
        print(f"added {table}.{column}")
    else:
        print(f"ok {table}.{column} exists")
conn.commit()
conn.close()
print("migration done")
