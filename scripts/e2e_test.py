"""Live smoke test:  python scripts/e2e_test.py https://your-site [--exam]

Without --exam it only reads. With --exam it sits one very short test per
published subject type under the name "SMOKE TEST (ignore)", which stays in
Student Results. It never uploads, changes or deletes papers.
"""
import sys

import httpx

base = sys.argv[1].rstrip("/")
c = httpx.Client(base_url=base, timeout=60, follow_redirects=True)
failed = 0


def check(name: str, ok: bool, extra: object = "") -> None:
    global failed
    failed += not ok
    print(("PASS " if ok else "FAIL ") + name, extra)


for page in ("/", "/exam", "/admin/login", "/admin/questions"):
    r = c.get(page)
    check(f"page {page}", r.status_code == 200 and '<div id="root">' in r.text)
check("api health", c.get("/api/health").json() == {"status": "ok"})
r = c.get("/api/health/db")
check("database reachable", r.status_code == 200, r.text)
for path in ("exams", "students", "config", "dashboard"):
    check(f"admin/{path} needs a login", c.get(f"/api/admin/{path}").status_code == 401)
r = c.get("/api/public/exam-info")
combos = r.json()["combos"]
check("exam-info", r.status_code == 200, {k: v["question_count"] for k, v in combos.items()})

done: set[str] = set()
for key, paper in combos.items() if "--exam" in sys.argv else ():
    code = paper["subject_code"]
    if code in done:
        continue
    done.add(code)
    print(f"--- {code}: {key}")
    s = c.post(
        "/api/public/session",
        json={"student_name": "SMOKE TEST (ignore)", "standard": key[:4], "section": "TEST", "exam_key": key},
    ).json()
    url = f"/api/public/session/{s['token']}"
    check("theme code", s["subject_code"] == code == ("ACC" if "accountancy" in key else "COM"), s["subject_code"])
    check("clock starts", c.post(url + "/begin").json()["remaining_seconds"] > 0)
    state = c.get(url + "/state").json()
    r = c.get("/api" + state["paper"])
    check("shared paper may be cached", "immutable" in r.headers.get("cache-control", ""), r.headers.get("x-vercel-cache", ""))
    again = c.get("/api" + state["paper"])
    check("second phone gets the same paper", again.text == r.text, again.headers.get("x-vercel-cache", ""))
    qs = r.json()["questions"]
    check("pages opened before this release still load", len(c.get(url + "/questions").json()["questions"]) == len(qs))
    check("all questions served", len(qs) == paper["question_count"], len(qs))
    check("answer key not sent", "correct" not in r.json()["questions"][0] and "is_correct" not in r.text and not state["feedback"])
    odd = [q["display_number"] for q in qs if len(q["options"]) != 4 or not q["text"] or any(not o["text"] for o in q["options"])]
    check("every question has text and 4 options", not odd, f"check question(s) {odd}" if odd else "")
    batch = [{"question_id": q["id"], "option_id": q["options"][0]["id"], "marked": False} for q in qs[:3]]
    res = c.post(url + "/answers", json={"answers": batch}).json()["results"]
    check("answers stored", all(x["ok"] for x in res))
    saved = c.get(url + "/state").json()["saved"]
    check("answers survive a reload", sum(1 for v in saved.values() if v["option_id"]) == 3)
    rep = c.post(url + "/submit", json={"answers": []}).json()["report_summary"]
    right = sum(1 for x in res if x["is_correct"])
    check("score", (rep["correct"], rep["total_questions"]) == (right, len(qs)), f"{rep['correct']} correct")
    check("pdf report", c.get(url + "/report/pdf").content.startswith(b"%PDF-"))

if "--exam" in sys.argv:
    check("an exam was taken", bool(done), done or "no published paper found")
print("\nALL PASSED" if not failed else f"\n{failed} FAILED")
sys.exit(bool(failed))
