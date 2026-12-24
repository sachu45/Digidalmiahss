"""Student examination workflow and administration rules."""
import threading

import datasets as ds
import pytest
from sqlalchemy import text

from app.db import engine
from app.models import StudentAnswer, StudentReport


def publish(admin, n=10, subject="11th-commerce", shuffle="both", rows=None):
    rows = rows or ds.dataset(n)
    r = admin.upload("p.csv", ds.to_csv(rows), subject=subject, shuffle=shuffle, duration_minutes=30)
    assert r.status_code == 200, r.text
    assert admin.post(f"/exam/{r.json()['exam_id']}/publish").status_code == 200
    return r.json()["exam_id"], {q["text"]: q["answer"] for q in rows}


class Student:
    def __init__(self, client, subject="11th-commerce", name="Priya"):
        r = client.post("/api/public/session", json={"student_name": name, "standard": subject[:4], "section": "a", "exam_key": f"{subject}-english"})
        assert r.status_code == 200, r.text
        self.info, self.c = r.json(), client
        self.base = f"/api/public/session/{r.json()['token']}"

    def begin(self):
        return self.c.post(self.base + "/begin").json()

    def paper(self):
        return self.c.get(self.base + "/questions").json()

    def answer(self, q, label, marked=False):
        oid = next(o["id"] for o in q["options"] if o["label"] == label) if label else None
        return self.c.post(self.base + "/answer", json={"question_id": q["id"], "option_id": oid, "marked": marked})

    def submit(self, answers=None):
        return self.c.post(self.base + "/submit", json={"answers": answers or []})


@pytest.mark.parametrize("subject,code", [("11th-commerce", "COM"), ("12th-accountancy", "ACC")])
def test_full_examination_with_250_questions(admin, client, subject, code):
    _, key = publish(admin, 250, subject)
    s = Student(client, subject)
    assert s.info["subject_code"] == code and s.info["started_at"] is None and s.info["total_questions"] == 250
    assert 1798 <= s.begin()["remaining_seconds"] <= 1800
    qs = s.paper()["questions"]
    assert len(qs) == 250 and {q["text"] for q in qs} == set(key)
    assert [q["id"] for q in qs] == [q["id"] for q in s.paper()["questions"]]  # stable on refresh
    for i, q in enumerate(qs[:200]):
        right = key[q["text"]]
        label = right if i < 150 else next(k for k in "abcd" if k != right)
        r = s.answer(q, label).json()
        assert r["is_correct"] is (i < 150) and r["correct_label"] == right
    s.answer(qs[210], None, marked=True)
    saved = s.paper()["saved"]
    assert sum(1 for v in saved.values() if v["option_id"]) == 200 and saved[str(qs[210]["id"])]["marked"]
    r = s.submit().json()["report_summary"]
    assert (r["correct"], r["incorrect"], r["unanswered"], r["percentage"]) == (150, 50, 50, 60.0)
    assert s.submit().json()["report_summary"] == r  # idempotent
    full = client.get(s.base + "/report").json()
    assert len(full["question_analysis"]) == 250
    pdf = client.get(s.base + "/report/pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF-")


def test_answers_are_not_in_the_page_until_answered(admin, client):
    publish(admin)
    s = Student(client)
    s.begin()
    r = client.get(s.base + "/questions")
    assert "is_correct" not in r.text and "explanation" not in r.text
    q = r.json()["questions"]
    marked = s.answer(q[0], None, marked=True).json()
    assert marked["correct_option_id"] is None and "correct_label" not in marked
    s.answer(q[1], "a")
    seen = {x["id"]: all("is_correct" in o for o in x["options"]) for x in s.paper()["questions"]}
    assert [i for i, v in seen.items() if v] == [q[1]["id"]]


def test_first_answer_is_locked(admin, client):
    publish(admin)
    s = Student(client)
    s.begin()
    q = s.paper()["questions"][0]
    assert s.answer(q, "a").status_code == 200
    assert s.answer(q, "a").status_code == 200
    r = s.answer(q, "b")
    assert r.status_code == 409 and "locked" in r.json()["detail"]
    s.answer(q, None, marked=True)
    saved = s.paper()["saved"][str(q["id"])]
    assert saved["marked"] and saved["option_id"] == next(o["id"] for o in q["options"] if o["label"] == "a")


def test_offline_answers_sync_once(admin, client, db):
    publish(admin, 200)
    s = Student(client)
    s.begin()
    qs = s.paper()["questions"]
    s.answer(qs[0], "a")
    batch = [{"question_id": q["id"], "option_id": q["options"][1]["id"], "marked": False} for q in qs[1:120]]
    b0 = next(o["id"] for o in qs[0]["options"] if o["label"] == "b")
    batch += [{"question_id": qs[0]["id"], "option_id": b0}, {"question_id": 10**8, "option_id": 1}, {"question_id": qs[150]["id"], "option_id": b0}]
    for _ in range(2):  # a retry after a lost reply changes nothing
        r = client.post(s.base + "/answers", json={"answers": batch}).json()
        assert sum(x["ok"] for x in r["results"]) == 119
    assert db.query(StudentAnswer).count() == 120


def test_submit_carries_unsent_answers(admin, client):
    _, key = publish(admin, 20)
    s = Student(client)
    s.begin()
    pending = [{"question_id": q["id"], "option_id": next(o["id"] for o in q["options"] if o["label"] == key[q["text"]])} for q in s.paper()["questions"]]
    assert s.submit(pending).json()["report_summary"]["percentage"] == 100.0


def expire(s):
    with engine.begin() as c:
        c.execute(text("UPDATE exam_sessions SET started_at='2024-01-01 10:00:00', expires_at='2024-01-01 10:30:00' WHERE token=:t"), {"t": s.info["token"]})


@pytest.mark.parametrize("path,method", [("/questions", "get"), ("/answers", "post"), ("/submit", "post"), ("", "get")])
def test_time_over_is_handled_on_every_route(admin, client, path, method):
    _, key = publish(admin)
    s = Student(client)
    s.begin()
    qs = s.paper()["questions"]
    s.answer(qs[0], key[qs[0]["text"]])
    expire(s)
    late = [{"question_id": q["id"], "option_id": q["options"][0]["id"]} for q in qs[1:]]
    r = getattr(client, method)(s.base + path, **({"json": {"answers": late}} if method == "post" else {}))
    assert r.status_code == 200, r.text
    rep = client.get(s.base + "/report").json()
    assert (rep["correct"], rep["unanswered"], rep["duration_seconds"]) == (1, 9, 1800)  # late answers do not count
    assert client.get(s.base).json()["auto_submitted"] is True


def test_begin_twice_does_not_restart_the_clock(admin, client):
    publish(admin)
    s = Student(client)
    assert s.begin()["expires_at"] == s.begin()["expires_at"]


def test_double_submit_race(admin, client, db):
    if engine.dialect.name == "sqlite":
        pytest.skip("needs real concurrent transactions (PostgreSQL)")
    publish(admin)
    s = Student(client)
    s.begin()
    codes = []
    ts = [threading.Thread(target=lambda: codes.append(s.submit().status_code)) for _ in range(6)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert codes == [200] * 6 and db.query(StudentReport).count() == 1


def test_markup_in_questions_does_not_break_the_pdf(admin, client):
    rows = ds.dataset(3)
    rows[0]["text"], rows[0]["options"]["a"] = "Is a < b & c > d </para>?", "<b>x"
    publish(admin, rows=rows)
    s = Student(client, name="<i>A & B")
    s.begin()
    s.answer(next(q for q in s.paper()["questions"] if "</para>" in q["text"]), "a")
    s.submit()
    assert client.get(s.base + "/report/pdf").status_code == 200


# ------------------------------------------------------- work done by the phone


def test_state_and_shared_paper_replace_the_big_download(admin, client):
    exam, key = publish(admin, 220)
    a, b = Student(client), Student(client, name="Second")
    a.begin()
    b.begin()
    state = client.get(a.base + "/state").json()
    assert state["paper"] == client.get(b.base + "/state").json()["paper"]  # one copy for the whole class
    assert state["feedback"] == {} and state["shuffle_options"] is True and sorted(state["question_order"]) != state["question_order"]
    r = client.get("/api" + state["paper"])
    assert "s-maxage" in r.headers["cache-control"] and "immutable" in r.headers["cache-control"]
    assert "is_correct" not in r.text and "explanation" not in r.text and "correct" not in r.text
    paper = r.json()["questions"]
    old = {q["id"]: q for q in a.paper()["questions"]}
    assert {q["id"] for q in paper} == set(old) == set(state["question_order"]) and len(paper) == 220
    assert all({o["id"]: o["text"] for o in q["options"]} == {o["id"]: o["text"] for o in old[q["id"]]["options"]} for q in paper)

    q = paper[2]  # item 3 has an explanation
    a.answer(q, "a")
    a.answer(paper[5], None, marked=True)
    state = client.get(a.base + "/state").json()
    right = next(o["id"] for o in q["options"] if o["label"] == key[q["text"]])
    assert state["feedback"] == {str(q["id"]): {"correct_option_id": right, "explanation": "Because rule 3 applies."}}
    assert state["saved"][str(paper[5]["id"])] == {"option_id": None, "marked": True}


def test_paper_address_cannot_be_guessed_and_changes_with_the_text(admin, client):
    exam, _ = publish(admin)
    s = Student(client)
    path = client.get(s.base + "/state").json()["paper"]
    assert client.get(f"/api/public/paper/{exam}/1-{'0' * 32}").status_code == 404
    q = admin.questions(exam)[0]
    body = {"text": "Corrected", "options": [{"label": o["label"], "text": o["text"]} for o in q["options"]], "correct_label": "a"}
    admin.put(f"/questions/{q['id']}", json=body)
    gone = client.get("/api" + path)
    assert gone.status_code == 404 and "immutable" not in gone.headers.get("cache-control", "")
    new = client.get(s.base + "/state").json()["paper"]
    assert new != path and client.get("/api" + new).json()["questions"][0]["text"] == "Corrected"


def test_state_after_time_is_over(admin, client):
    publish(admin)
    s = Student(client)
    s.begin()
    expire(s)
    state = client.get(s.base + "/state").json()
    assert state["session"]["status"] == "submitted" and "paper" not in state


# ------------------------------------------------------------ administration


def test_correcting_a_paper_students_already_answered(admin, client):
    e, _ = publish(admin)
    s = Student(client)
    s.begin()
    s.answer(next(q for q in s.paper()["questions"]), "a")
    for q in admin.questions(e):
        body = {"text": q["text"] + " (fixed)", "options": [{"label": o["label"], "text": o["text"] + "!"} for o in q["options"]], "correct_label": "b"}
        assert admin.put(f"/questions/{q['id']}", json=body).status_code == 200
    assert sum(1 for v in s.paper()["saved"].values() if v["option_id"]) == 1
    answered = int(next(iter(s.paper()["saved"])))
    assert admin.delete(f"/questions/{answered}").status_code == 409
    other = next(q["id"] for q in admin.questions(e) if q["id"] != answered)
    assert admin.delete(f"/questions/{other}").status_code == 200


def test_delete_unused_paper_and_archive_used_one(admin, client):
    e, _ = publish(admin)
    Student(client)
    assert admin.delete(f"/exam/{e}").json()["archived"] is True
    e2, _ = publish(admin)
    assert admin.delete(f"/exam/{e2}").json() == {"ok": True}


def test_shuffle_none_is_accepted(admin):
    e, _ = publish(admin)
    assert admin.put(f"/exam/{e}/shuffle", json={"mode": "none"}).json()["shuffle_mode"] == "none"


def test_admin_routes_need_a_login(client):
    for path in ("/dashboard", "/exams", "/students", "/config", "/upload/limits"):
        assert client.get("/api/admin" + path).status_code == 401
    assert client.post("/api/admin/upload/paper", files={"file": ("a.csv", b"x")}).status_code == 401


def test_password_guessing_is_throttled(client):
    bad = {"username": "test-admin", "password": "nope"}
    codes = [client.post("/api/admin/login", json=bad).status_code for _ in range(11)]
    assert codes == [401] * 10 + [429]


def test_changed_password_is_stored_hashed(admin, client, db):
    new = {"current_username": "test-admin", "current_password": "test-password", "new_username": "head", "new_password": "s3cret-pass"}
    try:
        assert client.post("/api/admin/change-credentials", json=new).status_code == 200
        assert db.execute(text("SELECT value FROM settings WHERE key='admin_password'")).scalar().startswith("pbkdf2$")
        assert client.post("/api/admin/login", json={"username": "head", "password": "s3cret-pass"}).status_code == 200
        assert client.post("/api/admin/login", json={"username": "test-admin", "password": "test-password"}).status_code == 401
    finally:
        db.execute(text("DELETE FROM settings WHERE key IN ('admin_username','admin_password')"))
        db.commit()


def test_password_saved_by_the_previous_version_still_works(client, db):
    try:
        db.execute(text("INSERT INTO settings(key, value) VALUES ('admin_username','old'),('admin_password','plain-old')"))
        db.commit()
        assert client.post("/api/admin/login", json={"username": "old", "password": "plain-old"}).status_code == 200
    finally:
        db.execute(text("DELETE FROM settings WHERE key IN ('admin_username','admin_password')"))
        db.commit()
