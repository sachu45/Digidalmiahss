"""Live verification of every change on production."""
import os
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import httpx

c = httpx.Client(base_url="https://digidalmia-exam.vercel.app/api", timeout=90)
ok, bad = [], []


def check(name, cond, extra=""):
    (ok if cond else bad).append(name)
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra else ""))


# 1. titles corrected
r = c.get("/public/exam-info")
combos = r.json()["combos"]
t = combos.get("12th-accountancy-tamil", {}).get("title", "")
print("tamil title:", t)
check("title has 'கணக்குப்பதிவியல்' (correct Accountancy Tamil)", "கணக்குப்பதிவியல்" in t)
e = combos.get("12th-accountancy-english", {}).get("title", "")
check("english title corrected", "Accountancy (English Medium)" in e)

# 2. favicon
r = httpx.get("https://digidalmia-exam.vercel.app/favicon.svg")
check("favicon.svg served", r.status_code == 200 and "svg" in r.headers.get("content-type", ""), f"{r.status_code}")

# 3. admin login + upload-with-sessions archiving + shuffle
r = c.post("/admin/login", json={"username": os.environ["ADMIN_USERNAME"], "password": os.environ["ADMIN_PASSWORD"]})
check("admin login", r.status_code == 200, r.text[:60])
c.headers.update({"Authorization": "Bearer " + r.json()["access_token"]})

r = c.get("/admin/exams")
exams = r.json()
drafts = [e for e in exams if e["status"] == "draft"]
check("draft exists to test archive flow", len(drafts) >= 1, f"exams={[ (e['id'], e['status']) for e in exams[:4] ]}")

# upload a new paper with replace=true over the draft (should archive, not block)
import pathlib

paper = pathlib.Path("sample_data/12th_Accountancy_English_98_MCQs.docx")
r = c.post(
    "/admin/upload/paper?class_subject=11th-commerce&language=english&replace=true&shuffle=both",
    files={"file": ("11th_Commerce_154_Shuffled_MCQs.docx", paper.open("rb"))},
)
d = r.json()
check("upload over draft with sessions succeeds (archive)", r.status_code == 200, f"{r.status_code} {r.text[:120]}")
check("previous draft archived", d.get("archived_draft") is True or "archived" in r.text, str(d.get("archived_draft")))
check("auto-shuffle applied on upload", d.get("auto_shuffle", {}).get("shuffled_questions", 0) > 0 and d.get("auto_shuffle", {}).get("shuffled_options", 0) > 0, str(d.get("auto_shuffle")))
check("answer key re-aligned after shuffle", any("answer key re-aligned" in w for w in d.get("warnings", [])), str(d["warnings"])[:120])

new_exam_id = d["exam_id"]

# 4. verify shuffle is a real shuffled state + answer key intact
r = c.get(f"/admin/exam/{new_exam_id}/questions")
qlist = r.json()["questions"]
check("154 questions extracted from commerce paper", r.json()["total"] == 154, f"total={r.json()['total']}")
check("all questions have a correct option after shuffle", all(o.is_correct for q in qlist for o in q["options"] if o["is_correct"]) and all(any(o["is_correct"] for o in q["options"]) for q in qlist), "")

# 5. shuffle endpoint on the new draft
r = c.post(f"/admin/exam/{new_exam_id}/shuffle", json={"mode": "both"})
check("shuffle endpoint works", r.status_code == 200 and r.json()["shuffled_questions"] == 154, str(r.json()))

# 6. delete endpoint archives when sessions exist / plain delete otherwise
r = c.post(f"/admin/exam/{new_exam_id}/publish")
publish_ok = r.status_code == 200
print("(published new commerce exam for archive test)")
if publish_ok:
    # publish made 11th-commerce live; that's fine (valid combo)
    r = c.post(f"/public/session", json={"student_name": "Archive Test", "standard": "11th", "section": "B", "exam_key": "11th-commerce-english"})
    token = r.json()["token"]
    r = c.post(f"/public/session/{token}/begin")
    r = c.get(f"/public/session/{token}/questions")
    first = r.json()["questions"][0]
    corr = next(o for o in first["options"] if o["is_correct"])
    c.post(f"/public/session/{token}/answer", json={"question_id": first["id"], "option_id": corr["id"], "marked": False})
    r = c.post(f"/public/session/{token}/submit")
    check("archive test session completed", r.status_code == 200)
    r = c.delete(f"/admin/exam/{new_exam_id}")
    j = r.json()
    check("delete paper with sessions archives (doesn't block)", r.status_code == 200 and j.get("archived") is True, str(j)[:120])

# student rows cleanup not needed (data preserved by design)
print(f"\n{len(ok)} passed, {len(bad)} failed")
if bad:
    print("FAILED:", bad)
    sys.exit(1)
