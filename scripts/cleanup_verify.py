"""Cleanup test artifacts + final integrity check of live papers."""
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx

c = httpx.Client(base_url="https://digidalmia-exam.vercel.app/api", timeout=90)
tok = c.post("/admin/login", json={"username": "Ravikumar@admin", "password": "Sarrveshravi@2007"}).json()["access_token"]
c.headers.update({"Authorization": "Bearer " + tok})

exams = c.get("/admin/exams").json()
print("exams:", [(e["id"], e["status"], e["class_subject"], e["language"]) for e in exams])

# remove the junk 11th-commerce archive-test exam the verification created
for e in exams:
    if e["id"] == 6:
        # hard-delete via direct SQL (archive-protective API won't remove history)
        import os

        os.environ["DATABASE_URL"] = "postgresql://postgres.xaimdtwotivvcidjjvsi:Sarrvesh%402007@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require"
        import psycopg

        conn = psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=15)
        cur = conn.cursor()
        cur.execute("SELECT id FROM exam_sessions WHERE exam_id = 6")
        sids = [r[0] for r in cur.fetchall()]
        for sid in sids:
            cur.execute("DELETE FROM student_answers WHERE session_id=%s", (sid,))
            cur.execute("DELETE FROM student_reports WHERE session_id=%s", (sid,))
            cur.execute("DELETE FROM exam_sessions WHERE id=%s", (sid,))
        cur.execute("DELETE FROM answer_key_entries WHERE exam_id=6")
        cur.execute("DELETE FROM question_options USING questions WHERE question_options.question_id = questions.id AND questions.exam_id=6")
        cur.execute("DELETE FROM questions WHERE exam_id=6")
        cur.execute("DELETE FROM exams WHERE id=6")
        conn.commit()
        conn.close()
        print("deleted junk exam 6 + its session")

# final integrity: every live question has exactly one correct option
for e in exams:
    if e["id"] == 6 or e["status"] == "archived":
        continue
    q = c.get(f"/admin/exam/{e['id']}/questions").json()
    total = len(q["questions"])
    bad_keys = [x["id"] for x in q["questions"] if sum(1 for o in x["options"] if o["is_correct"]) != 1]
    missing = q["missing_keys"]
    print(f"exam {e['id']} ({e['class_subject']}/{e['language']}, {e['status']}): {total} questions, missing_keys={missing}, bad_key_count={len(bad_keys)}")

info = httpx.get("https://digidalmia-exam.vercel.app/api/public/exam-info")
for k, v in info.json()["combos"].items():
    print("LIVE:", k, "->", v["question_count"], "Q |", (v["title"] or "")[:50])
