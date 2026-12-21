"""Fix exam titles with the correctly spelled Tamil for Accountancy."""
import os
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
os.environ["DATABASE_URL"] = "postgresql://postgres.xaimdtwotivvcidjjvsi:Sarrvesh%402007@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require"
import psycopg

TITLE = {
    "tamil": "12ஆம் வகுப்பு – கணக்குப்பதிவியல் (தமிழ் வழி) | அலகுகள் 1–10 | 98 மதிப்பெண்கள்",
    "english": "12th Standard – Accountancy (English Medium) | Units 1–10 | 98 Marks",
}

conn = psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=15)
cur = conn.cursor()
cur.execute("SELECT id, title, language, status FROM exams ORDER BY id")
rows = cur.fetchall()
updates = 0
for exam_id, title, language, status in rows:
    if language in TITLE and title != TITLE[language]:
        cur.execute("UPDATE exams SET title = %s WHERE id = %s", (TITLE[language], exam_id))
        updates += 1
        print(f"updated exam {exam_id}: {title[:40]} -> {TITLE[language][:40]}")
    else:
        print(f"kept exam {exam_id}: {title[:40]}")
conn.commit()
conn.close()
print("done,", updates, "title(s) corrected")
