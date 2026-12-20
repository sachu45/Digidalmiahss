"""E2E test for v2 flow: name + 8-combo dropdown, no difficulty levels,
warning/confirm start, all questions shown, instant feedback, subject/language
reports. Run: python scripts/e2e_test.py  (backend on :8000)"""
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import os

import httpx

BASE = os.environ.get("MCQ_TEST_BASE", "http://localhost:8000") + "/api"
client = httpx.Client(base_url=BASE, timeout=60)
admin = client
PAPER = "sample_data/12th_Accountancy_English_98_MCQs.docx"

passed, failed = [], []


def check(name, cond, extra=""):
    (passed if cond else failed).append(name)
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra else ""))


# --- parser engine: English + Tamil + numeric + table key formats ---
sys.path.insert(0, "backend")
from app.services.extract import parse_answer_key_text, parse_mcq_text  # noqa: E402

tamil_text = """SAMPLE TEST
1. Which is correct?
(1) One
(2) Two
3. தமிழ் வினா
(அ) விடை ஒன்று
(ஆ) விடை இரண்டு
(இ) விடை மூன்று
(ஈ) விடை நான்கு
4. A. first B. second C. third D. fourth
"""
qs, _ = parse_mcq_text(tamil_text)
check("engine: numeric options (1)(2)", len(qs) >= 1 and list(qs[0].options.keys()) == ["a", "b"], str(qs[0].options if qs else []))
tamil_q = next((q for q in qs if "தமிழ்" in q.text), None)
check("engine: Tamil options (அ)(ஆ)(இ)(ஈ)", tamil_q is not None and list(tamil_q.options.keys()) == ["a", "b", "c", "d"], str(tamil_q.options if tamil_q else None))
dot_q = next((q for q in qs if q.options and q.options.get("c", "").startswith("third")), None)
check("engine: A. B. C. D. inline style", dot_q is not None, str([q.options for q in qs]))
key = parse_answer_key_text("1 | (d) | 18 | (d) | 35 | (அ)\n17 - c")
check("engine: table + dash + Tamil key", key[:3] == [("1", "d"), ("18", "d"), ("35", "a")] and ("17", "c") in key, str(key))

# --- admin ---
r = admin.post("/admin/login", json={"username": "admin", "password": "admin123"})
check("admin login", r.status_code == 200)
admin.headers.update({"Authorization": "Bearer " + r.json()["access_token"]})

with open(PAPER, "rb") as f:
    r = admin.post(
        "/admin/upload/paper?class_subject=12th-accountancy&language=english&replace=true",
        files={"file": ("12th_Accountancy_English_98_MCQs.docx", f)},
    )
check("paper upload (tagged class/subject + medium)", r.status_code == 200, r.text[:120])
d = r.json()
exam_id = d["exam_id"]
check("98 questions extracted", d["question_count"] == 98, f"count={d['question_count']}")
check("embedded key auto-matched 98/98", d.get("answer_key", {}).get("matched") == 98, str(d.get("answer_key")))
check("no difficulty system anywhere", "difficulty" not in r.text and "counts" not in d, "")

r = admin.put(f"/admin/exam/{exam_id}/meta", json={"duration_minutes": 25})
check("per-paper timer set (admin control)", r.status_code == 200)

r = admin.post(f"/admin/exam/{exam_id}/publish")
check("publish", r.status_code == 200 and r.json()["missing_keys"] == 0)

info = client.get(BASE + "/public/exam-info").json()
combo = "12th-accountancy-english"
check("exam-info lists the combo (1 of 8)", combo in info.get("combos", {}) and info["combos"][combo]["question_count"] == 98, str(info.get("combos", {}).keys()))

# invalid combo must be rejected
r = client.post(BASE + "/public/session", json={"student_name": "X", "exam_key": "11th-commerce-english"})
check("combo without published paper rejected", r.status_code == 400, r.text[:80])

# --- student flow ---
r = client.post(BASE + "/public/session", json={"student_name": "Test Student", "exam_key": combo})
check("register: name + dropdown combo", r.status_code == 200, r.text[:100])
token = r.json()["token"]
headers = None

# timer must NOT be started yet
check("timer not started before confirm", r.json()["started_at"] is None)
r = client.post(f"{BASE}/public/session/{token}/begin")
check("warning-confirm starts timer (25 min)", r.status_code == 200 and r.json()["remaining_seconds"] in (1499, 1500), str(r.json().get("remaining_seconds")))

r = httpx.get(f"{BASE}/public/session/{token}/questions")
q = r.json()
total = len(q["questions"])
check("ALL questions shown (98 for the combo)", total == 98, f"total={total}")
check("options carry correct flags for on-spot feedback", any(o.get("is_correct") for qz in q["questions"][:10] for o in qz["options"]), "")

# instant feedback: answer Q1 correctly (key says (d))
q1 = q["questions"][0]
correct_opt = next(o for o in q1["options"] if o["is_correct"])
r = client.post(f"{BASE}/public/session/{token}/answer", json={"question_id": q1["id"], "option_id": correct_opt["id"], "marked": False})
fb = r.json()
check("on-spot feedback: correct option -> is_correct true", r.status_code == 200 and fb.get("is_correct") is True, str(fb))

wrong_opt = next(o for o in q1["options"] if not o["is_correct"])
r = client.post(f"{BASE}/public/session/{token}/answer", json={"question_id": q1["id"], "option_id": wrong_opt["id"], "marked": False})
check("on-spot feedback: wrong option -> is_correct false + correct label", r.json().get("is_correct") is False and r.json().get("correct_label"), str(r.json()))

# restore correct answer, do 60% coverage
key_map = {}
adminq = admin.get(f"/admin/exam/{exam_id}/questions").json()["questions"]
for qz in q["questions"]:
    corr = next(o for o in qz["options"] if o["is_correct"])
    key_map[qz["id"]] = corr["id"]
answer_upto = int(total * 0.6)
for i, qz in enumerate(q["questions"]):
    if i < answer_upto:
        client.post(f"{BASE}/public/session/{token}/answer", json={"question_id": qz["id"], "option_id": key_map[qz["id"]]})
r = client.post(f"{BASE}/public/session/{token}/answer", json={"question_id": q["questions"][answer_upto - 1]["id"], "option_id": None, "marked": True})
check("mark for review still works", r.status_code == 200)

r = client.post(f"{BASE}/public/session/{token}/submit")
check("submit + evaluation", r.status_code == 200, r.text[:120])
summary = r.json()["report_summary"]
check("scored 60% answered correctly", summary["correct"] >= answer_upto - 1, f"correct={summary['correct']}")
check("report carries class/subject + medium", summary["class_subject"] == "12th-accountancy" and summary["language"] == "english", str(summary))

r = client.post(f"{BASE}/public/session/{token}/submit")
check("duplicate submit idempotent", r.json()["report_summary"]["marks_obtained"] == summary["marks_obtained"])

r = httpx.get(f"{BASE}/public/session/{token}/report")
check("full report rows = 98", r.status_code == 200 and len(r.json()["question_analysis"]) == 98)

r = httpx.get(f"{BASE}/public/session/{token}/report/pdf")
check("student PDF", r.status_code == 200 and r.content[:5] == b"%PDF-", f"{len(r.content)}b")

# --- admin views ---
r = admin.get(f"/admin/students?class_subject=12th-accountancy&language=english")
rows = r.json()["students"]
check("admin results filter by subject+medium", r.status_code == 200 and len(rows) >= 1, f"n={len(rows)}")
r = admin.get(f"/admin/students/report/{rows[0]['session_id']}/pdf")
check("admin report PDF", r.status_code == 200 and r.content[:5] == b"%PDF-")

r = admin.get("/admin/dashboard")
dash = r.json()
check("dashboard: papers list + subject breakdown", r.status_code == 200 and any(e["class_subject"] == "12th-accountancy" for e in dash["exams"]), "")

r = admin.get("/admin/ai/usage")
check("AI usage + budget tracking intact", r.status_code == 200 and r.json()["budget_limit"] == 5.0)

# security
r = httpx.get(BASE + "/admin/dashboard")
check("admin routes protected", r.status_code == 401)

print(f"\n{len(passed)} passed, {len(failed)} failed")
if failed:
    print("FAILED:", failed)
    sys.exit(1)

