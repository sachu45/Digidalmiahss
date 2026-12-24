"""Check stored exam titles and find misspelled Tamil/English strings."""
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import os

os.environ["DATABASE_URL"]  # must be set in your shell
import psycopg

conn = psycopg.connect(
    os.environ["DATABASE_URL"].replace("postgres://", "postgresql://"), connect_timeout=15
)
cur = conn.cursor()
cur.execute("SELECT id, title, class_subject, language, status FROM exams ORDER BY id")
for row in cur.fetchall():
    print(row)
conn.close()
