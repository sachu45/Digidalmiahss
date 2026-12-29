import os
import sys
import time

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx

c = httpx.Client(base_url="https://digidalmia-exam.vercel.app/api", timeout=600)
tok = c.post("/admin/login", json={"username": os.environ["ADMIN_USERNAME"], "password": os.environ["ADMIN_PASSWORD"]}).json()["access_token"]
c.headers.update({"Authorization": "Bearer " + tok})
t0 = time.perf_counter()
r = c.post(
    "/admin/upload/paper?class_subject=11th-commerce&language=english&replace=true",
    files={"file": ("11th_Commerce_154_Shuffled_MCQs.docx", open("sample_data/11th_Commerce_Live.docx", "rb"))},
)
dt = time.perf_counter() - t0
d = r.json()
print("status:", r.status_code, f"time={dt:.2f}s | db_ms={d.get('timings_ms', {}).get('database')}")
print("exam_id:", d.get("exam_id"), "| questions:", d.get("question_count"), "| title:", (d.get("title") or "")[:50])
print("key:", d.get("answer_key"))
r2 = c.get(f"/admin/exam/{d['exam_id']}/questions")
print("missing_keys:", r2.json()["missing_keys"], "| status:", r2.json()["exam"]["status"])
