import sqlite3
from pathlib import Path

DB = Path(__file__).parent.parent / "backend" / "data" / "exam.db"
conn = sqlite3.connect(str(DB))
cur = conn.cursor()
row = cur.execute("SELECT id FROM exam_sessions WHERE student_name = 'Lock Test'").fetchone()
if row:
    sid = row[0]
    cur.execute("DELETE FROM student_answers WHERE session_id = ?", (sid,))
    cur.execute("DELETE FROM student_reports WHERE session_id = ?", (sid,))
    cur.execute("DELETE FROM exam_sessions WHERE id = ?", (sid,))
    conn.commit()
    print("removed test session", sid)
else:
    print("no test session found")
conn.close()
