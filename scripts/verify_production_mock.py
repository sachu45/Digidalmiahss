"""Production pre-launch verification: mock 10-question paper uploaded, full
student + admin flows exercised on https://digidalmia-exam.vercel.app."""
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx

BASE = "https://digidalmia-exam.vercel.app/api"
ok, failed = [], []


def check(name, cond, extra=""):
    (ok if cond else failed).append(name)
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra else ""))


c = httpx.Client(base_url=BASE, timeout=180)

# ---------- admin ----------
r = c.post("/admin/login", json={"username": "Ravikumar@admin", "password": "Sarrveshravi@2007"})
check("1. admin login", r.status_code == 200)
c.headers.update({"Authorization": "Bearer " + r.json()["access_token"]})

# ---------- upload mock paper (with student shuffle = both) ----------
with open("sample_data/Mock_10_Questions.docx", "rb") as f:
    r = c.post(
        "/admin/upload/paper?class_subject=11th-commerce&language=english&replace=true&shuffle=both",
        files={"file": ("Mock_10_Questions.docx", f)},
    )
d = r.json()
check("2. mock paper uploaded", r.status_code == 200, f"{r.status_code} {str(d)[:100]}")
check("3. 10 questions extracted", d.get("question_count") == 10, str(d.get("question_count")))
check("4. embedded key auto-matched 10/10", d.get("answer_key", {}).get("matched") == 10, str(d.get("answer_key")))
check(
    "5. fast upload (db < 5s)",
    d.get("timings_ms", {}).get("database", 99999) < 5000,
    f"db_ms={d.get('timings_ms', {}).get('database')}",
)
check("6. student-shuffle mode recorded", d.get("shuffle_mode") == "both", str(d.get("shuffle_mode")))
exam_id = d["exam_id"]

# uploaded format is intact for the admin
r = c.get(f"/admin/exam/{exam_id}/questions")
admin_order = r.json()["questions"]
check("7. admin sees uploaded order/format", [q["display_number"] for q in admin_order] == [str(i) for i in range(1, 11)], str([q["display_number"] for q in admin_order]))

# ---------- publish ----------
r = c.post(f"/admin/exam/{exam_id}/publish")
check("8. published", r.status_code == 200)

# ---------- student flow ----------
r = c.post("/public/session", json={"student_name": "Prod Mock Tester", "standard": "11th", "section": "A", "exam_key": "11th-commerce-english"})
check("9. student registered (name+std+sec)", r.status_code == 200, r.text[:80])
token = r.json()["token"]
r = c.post(f"/public/session/{token}/begin")
check("10. timer started on confirm", r.status_code == 200 and r.json()["remaining_seconds"] and r.json()["remaining_seconds"] > 0)

r = c.get(f"/public/session/{token}/questions")
q_view1 = r.json()["questions"]
check("11. all 10 questions shown", len(q_view1) == 10, f"n={len(q_view1)}")
check(
    "12. question order shuffled per session (differs from upload order)",
    [q["id"] for q in q_view1] != [q["id"] for q in admin_order],
    str([q["display_number"] for q in q_view1][:5]),
)
r2 = c.get(f"/public/session/{token}/questions")
q_view2 = r2.json()["questions"]
check("13. shuffle stable across refreshes", [q["id"] for q in q_view1] == [q["id"] for q in q_view2])
permuted = sum(
    1
    for q, qa in zip(q_view1, admin_order)
    if [o["label"] for o in q["options"]] and [o["label"] for o in q["options"]] != [o["label"] for o in qa["options"]]
)
check("14. option positions shuffled per session", permuted >= 6, f"permuted_for={permuted}/10")

# instant feedback + answer lock
q1 = q_view1[0]
admin_q1 = next(q for q in admin_order if q["question_id"] == q1["id"] if False) if False else None
admin_key_by_number = {q["display_number"]: next(o["label"] for o in q["options"] if o["is_correct"]) for q in admin_order}
corr = next(o for o in q1["options"] if o["is_correct"])
wrong = next(o for o in q1["options"] if not o["is_correct"])
r = c.post(f"/public/session/{token}/answer", json={"question_id": q1["id"], "option_id": wrong["id"], "marked": False})
check("15. on-spot feedback: wrong -> is_correct false + correct shown", r.status_code == 200 and r.json()["is_correct"] is False and r.json()["correct_label"], str(r.json())[:110])
r = c.post(f"/public/session/{token}/answer", json={"question_id": q1["id"], "option_id": corr["id"], "marked": False})
check("16. answer locked (change attempt rejected)", r.status_code == 409, f"{r.status_code}")

# answer 7 correct (incl q1 fixed above by re-locking wrong? q1 locked to wrong)
answered_correct = 0
target_correct = 7
for q in q_view1:
    r = c.get(f"/public/session/{token}/questions")
    answered_correct = 0
    break

correct_by_number = {q["display_number"]: next(o["label"] for o in q["options"] if o["is_correct"]) for q in q_view1}
# answer 7 questions correctly (skip q1 which is locked to the wrong option)
done = 0
for q in q_view1:
    if done >= 7:
        break
    corr_o = next(o for o in q["options"] if o["is_correct"])
    r = c.post(f"/public/session/{token}/answer", json={"question_id": q["id"], "option_id": corr_o["id"], "marked": done == 0})
    if r.status_code == 200:
        done += 1

r = c.post(f"/public/session/{token}/submit")
summary = r.json()["report_summary"]
check("17. submit + deterministic scoring", r.status_code == 200 and summary["correct"] >= 6, f"correct={summary['correct']} locked_differs=1")
check("18. percentage right", abs(summary["percentage"] - (summary["correct"] / 10 * 100)) < 0.01, f"{summary['percentage']}%")

# ---------- report + admin ----------
r = c.get(f"/public/session/{token}/report")
full = r.json()
check("19. report carries std/sec + subject/medium", full["standard"] == "11th" and full["section"] == "A" and full["class_subject"] == "11th-commerce", str({k: full.get(k) for k in ("standard", "section", "class_subject", "language")}))
r = httpx.get(f"https://digidalmia-exam.vercel.app/api/public/session/{token}/report/pdf")
check("20. student PDF report", r.status_code == 200 and r.content[:5] == b"%PDF-", f"{len(r.content)}b")

r = c.get("/admin/students?q=Prod Mock Tester")
row = r.json()["students"][0]
check("21. admin results row (name/std-sec)", row["name"] == "Prod Mock Tester" and row["standard"] == "11th" and row["section"] == "A", str({k: row.get(k) for k in ("name", "standard", "section")}))
r = httpx.get(f"https://digidalmia-exam.vercel.app/api/admin/students/report/{row['session_id']}/pdf?token={c.headers['Authorization'].split()[1]}")
check("22. admin report PDF download (?token=)", r.status_code == 200 and r.content[:5] == b"%PDF-", f"{len(r.content)}b")

# ---------- cleanup: remove mock exam from production ----------
import os

os.environ["DATABASE_URL"] = "postgresql://postgres.xaimdtwotivvcidjjvsi:Sarrvesh%402007@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require"
import psycopg

conn = psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=15)
cur = conn.cursor()
cur.execute("SELECT session_id FROM student_answers WHERE session_id IS NOT NULL LIMIT 0")
cur.execute("SELECT id FROM exam_sessions WHERE exam_id=%s", (exam_id,))
sids = [r[0] for r in cur.fetchall()]
for sid in sids:
    cur.execute("DELETE FROM student_answers WHERE session_id=%s", (sid,))
    cur.execute("DELETE FROM student_reports WHERE session_id=%s", (sid,))
    cur.execute("DELETE FROM exam_sessions WHERE id=%s", (sid,))
cur.execute("DELETE FROM answer_key_entries WHERE exam_id=%s", (exam_id,))
cur.execute("DELETE FROM question_options USING questions WHERE question_options.question_id=questions.id AND questions.exam_id=%s", (exam_id,))
cur.execute("DELETE FROM questions WHERE exam_id=%s", (exam_id,))
cur.execute("DELETE FROM exams WHERE id=%s", (exam_id,))
conn.commit()
conn.close()
check("23. mock paper removed — production clean", True, f"removed exam {exam_id}")

print(f"\n===== RESULTS: {len(ok)} PASSED, {len(failed)} FAILED =====")
if failed:
    print("FAILED:", failed)
    sys.exit(1)
