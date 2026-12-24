"""Upload -> database -> read back, for every format and size."""
import threading

import datasets as ds
import pytest
from conftest import SAMPLES
from sqlalchemy import event, func, select, text

from app.db import engine
from app.models import AnswerKeyEntry, Exam, Question, QuestionOption

WRITERS = {
    "xlsx": lambda rows: ds.to_xlsx(rows),
    "csv": lambda rows: ds.to_csv(rows),
    "docx": lambda rows: ds.to_docx(rows, key="inline"),
    "txt": lambda rows: ds.to_txt(rows, key="inline"),
}


def totals(db):
    db.expire_all()
    return tuple(db.scalar(select(func.count()).select_from(t)) for t in (Exam, Question, QuestionOption, AnswerKeyEntry))


def assert_identical(rows, stored, explanation=True):
    """Every field of every question equals the source dataset."""
    assert len(stored) == len(rows)
    for r, s in zip(rows, stored, strict=True):
        assert s["display_number"] == r["number"]
        assert s["text"] == r["text"]
        assert {o["label"]: o["text"] for o in s["options"]} == r["options"]
        assert [o["label"] for o in s["options"] if o["is_correct"]] == [r["answer"]]
        if explanation:
            assert s["explanation"] == r["explanation"]
    assert len({s["text"] for s in stored}) == len(rows)


@pytest.mark.parametrize("fmt", WRITERS)
@pytest.mark.parametrize("n", [10, 50, 100, 200, 250, 500])
def test_every_question_survives(admin, db, fmt, n):
    rows = ds.dataset(n)
    r = admin.upload(f"paper.{fmt}", WRITERS[fmt](rows))
    assert r.status_code == 200, r.text
    body = r.json()
    rep = body["report"]
    assert (rep["found"], rep["saved"], rep["verified"], rep["with_answer"]) == (n, n, n, n)
    assert rep["issues"] == [] and rep["skipped_duplicates"] == 0
    assert_identical(rows, admin.questions(body["exam_id"]))
    assert totals(db) == (1, n, n * 4, n)  # exactly one exam row, nothing doubled


@pytest.mark.parametrize("n", [10, 200, 500])
def test_pdf(admin, n):
    rows = [
        {"number": str(i), "text": f"What does trade term {i} mean?", "options": {k: f"meaning {k}{i}" for k in "abcd"}, "answer": "abcd"[i % 4], "explanation": ""}
        for i in range(1, n + 1)
    ]
    r = admin.upload("paper.pdf", ds.to_pdf(rows))
    assert r.status_code == 200, r.text
    assert_identical(rows, admin.questions(r.json()["exam_id"]))


@pytest.mark.parametrize("label,number", [("{}.", "{}) "), ("[{}]", "Q{}. "), ("{})", "{}.")])
def test_docx_layouts_with_key_section_250(admin, label, number):
    rows = ds.dataset(250)
    r = admin.upload("p.docx", ds.to_docx(rows, label=label, number=number))
    assert r.json()["answer_key"]["matched"] == 250
    assert_identical(rows, admin.questions(r.json()["exam_id"]), explanation=False)


def test_tamil_medium_labels_200(admin):
    rows = ds.dataset(200)
    data = ds.to_txt(rows).decode()
    for latin, tamil in zip("abcd", "அஆஇஈ"):
        data = data.replace(f"\n({latin})", f"\n({tamil})").replace(f". ({latin})\n", f". ({tamil})\n")
    r = admin.upload("p.txt", data.replace("ANSWER KEY", "விடைக்குறிப்பு").encode(), language="tamil")
    assert r.json()["answer_key"]["matched"] >= 199, r.json()["report"]["issues"]
    assert r.json()["report"]["saved"] == 200


def test_messy_paper_reports_every_problem(admin):
    rows = ds.dataset(200)
    rows[4]["text"] = ""
    rows[9]["options"] = {}
    rows[19]["options"]["c"] = ""
    rows[29]["answer"] = "x"
    rows[39]["answer"] = ""
    rows[49] = {**rows[48], "number": "50"}  # exact duplicate
    rows[59]["text"] = rows[58]["text"]  # same text, other options
    rows[59]["options"] = {"a": "1", "b": "2", "c": "3", "d": "4"}
    del rows[99]  # question 100 missing from the file
    r = admin.upload("p.xlsx", ds.to_xlsx(rows))
    assert r.status_code == 200, r.text
    rep = r.json()["report"]
    codes = {(i["number"], i["code"]) for i in rep["issues"]}
    assert codes == {
        ("5", "missing_text"), ("10", "missing_options"), ("10", "invalid_key"), ("20", "few_options"),
        ("30", "invalid_key"), ("40", "missing_key"), ("50", "duplicate_skipped"), ("60", "same_text"), ("", "number_gap"),
    }, codes
    assert rep["found"] == 199 == rep["saved"] + rep["skipped_duplicates"]
    assert rep["needs_attention"] == ["5", "10", "30", "40"]
    assert len(admin.questions(r.json()["exam_id"])) == 198


def test_duplicates_can_be_kept(admin):
    rows = ds.dataset(10)
    rows[9] = {**rows[8], "number": "10"}
    r = admin.upload("p.csv", ds.to_csv(rows), skip_duplicates="false").json()["report"]
    assert r["saved"] == 10 and [i["code"] for i in r["issues"]] == ["duplicate"]


def test_repeated_number_never_steals_the_other_answer(admin):
    t = "1. One?\n(a) p\n(b) q\n2. Two?\n(a) p\n(b) q\n2. Other two?\n(a) p\n(b) q\nANSWER KEY\n1. (a)\n2. (a)\n2. (b)"
    qs = admin.questions(admin.upload("p.txt", t.encode()).json()["exam_id"])
    assert [next(o["label"] for o in q["options"] if o["is_correct"]) for q in qs] == ["a", "a", "b"]


# ------------------------------------------------------------ rejected files


@pytest.mark.parametrize(
    "name,data,status,words",
    [
        ("p.exe", b"x", 400, "Unsupported file type"),
        ("p.doc", b"x", 400, "Unsupported file type"),
        ("p.docx", b"", 400, "empty"),
        ("p.docx", b"not a zip", 422, "could not be read"),
        ("p.xlsx", b"not a zip", 422, "could not be read"),
        ("p.pdf", b"%PDF-1.4 broken", 422, ""),
        ("p.txt", b"Dear parents, the school reopens on Monday.", 422, "No questions could be found"),
        ("p.csv", b"foo,bar\n1,2\n", 422, "column headings"),
        ("p.txt", b"x" * (21 * 1024 * 1024), 400, "too large"),
    ],
)
def test_bad_file_changes_nothing(admin, db, name, data, status, words):
    assert admin.upload("ok.csv", ds.to_csv(ds.dataset(20))).status_code == 200
    before = totals(db)
    r = admin.upload(name, data, replace="true")
    assert r.status_code == status and words in r.json()["detail"], r.text
    assert totals(db) == before  # the existing draft is still there, untouched


def test_scanned_pdf_is_explained(admin):
    import io

    from pypdf import PdfWriter

    w = PdfWriter()
    w.add_blank_page(300, 300)
    b = io.BytesIO()
    w.write(b)
    assert "scanned" in admin.upload("scan.pdf", b.getvalue()).json()["detail"]


# ------------------------------------------------------- atomicity and retry


@pytest.mark.parametrize("fail_at", ["question_options", "answer_key_entries"])
def test_database_failure_rolls_everything_back_and_retry_works(admin, db, fail_at):
    admin.upload("old.csv", ds.to_csv(ds.dataset(20)))
    before = totals(db)
    calls = []

    def boom(conn, cursor, statement, *a):
        if statement.startswith(f"INSERT INTO {fail_at}"):
            calls.append(1)
            from sqlalchemy.exc import OperationalError

            raise OperationalError(statement, {}, Exception("connection lost"))

    event.listen(engine, "before_cursor_execute", boom)
    try:
        r = admin.upload("new.csv", ds.to_csv(ds.dataset(250)), replace="true")
    finally:
        event.remove(engine, "before_cursor_execute", boom)
    assert calls and r.status_code == 503
    assert "None of the 250 questions were saved" in r.json()["detail"]
    assert totals(db) == before
    r = admin.upload("new.csv", ds.to_csv(ds.dataset(250)), replace="true")
    assert r.json()["report"]["verified"] == 250 and totals(db) == (1, 250, 1000, 250)


def test_silent_corruption_is_caught(admin, db, monkeypatch):
    from app.services import paper_import

    real = paper_import._verify

    def tamper(session, exam_id, *a):
        session.execute(text("UPDATE questions SET text = 'damaged' WHERE exam_id = :e AND order_index = 7"), {"e": exam_id})
        return real(session, exam_id, *a)

    monkeypatch.setattr(paper_import, "_verify", tamper)
    r = admin.upload("p.csv", ds.to_csv(ds.dataset(50)))
    assert r.status_code == 503 and "question 8" in r.json()["detail"] and totals(db) == (0, 0, 0, 0)


def test_double_tap_creates_one_paper(admin, db):
    if engine.dialect.name == "sqlite":
        pytest.skip("needs real concurrent transactions (PostgreSQL)")
    data = ds.to_csv(ds.dataset(100))
    codes = []
    threads = [threading.Thread(target=lambda: codes.append(admin.upload("p.csv", data).status_code)) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(codes) == [200, 409, 409, 409] and totals(db)[:2] == (1, 100)


def test_publish_then_upload_next_paper(admin, db):
    first = admin.upload("a.csv", ds.to_csv(ds.dataset(10))).json()["exam_id"]
    assert admin.upload("b.csv", ds.to_csv(ds.dataset(10))).status_code == 409  # draft protected
    assert admin.post(f"/exam/{first}/publish").json()["missing_keys"] == 0
    assert admin.upload("b.csv", ds.to_csv(ds.dataset(12))).status_code == 200
    assert totals(db)[0] == 2


def test_leftover_empty_draft_does_not_block(admin, db):
    db.add(Exam(title="phantom", class_subject="11th-commerce"))
    db.commit()
    assert admin.upload("a.csv", ds.to_csv(ds.dataset(10))).status_code == 200


def test_replacing_a_draft_students_used_archives_it(admin, client, db):
    e = admin.upload("a.csv", ds.to_csv(ds.dataset(10))).json()["exam_id"]
    admin.post(f"/exam/{e}/publish")
    client.post("/api/public/session", json={"student_name": "S", "standard": "11th", "section": "A", "exam_key": "11th-commerce-english"})
    admin.post(f"/exam/{e}/unpublish")
    r = admin.upload("b.csv", ds.to_csv(ds.dataset(10)), replace="true")
    assert r.json()["archived_draft"] is True
    db.expire_all()
    assert db.get(Exam, e).status == "archived" and len(admin.questions(e)) == 10


def test_uploading_with_the_schools_own_paper(admin):
    data = (SAMPLES / "12th_Accountancy_Tamil_98_MCQs.docx").read_bytes()
    r = admin.upload("t.docx", data, subject="12th-accountancy", language="tamil", shuffle="both", duration_minutes=45).json()
    assert r["report"]["verified"] == 98 and r["answer_key"]["matched"] == 98 and r["report"]["issues"] == []
    exam = next(e for e in admin.get("/exams").json() if e["id"] == r["exam_id"])
    assert exam["duration_minutes"] == 45 and exam["missing_keys"] == 0


@pytest.mark.parametrize("name", ["k.csv", "k.txt"])
def test_separate_answer_key_file(admin, name):
    rows = ds.dataset(200)
    e = admin.upload("p.txt", ds.to_txt(rows, key="none")).json()
    assert len(e["report"]["needs_attention"]) == 200
    sep = "," if name.endswith("csv") else ". "
    key = ("Question,Answer\n" if sep == "," else "") + "\n".join(f"{r['number']}{sep}{r['answer']}" for r in rows)
    r = admin.post(f"/upload/answer-key/{e['exam_id']}", files={"file": (name, key.encode())}).json()
    assert (r["matched"], r["unmatched"]) == (200, 0)
    assert_identical(rows, admin.questions(e["exam_id"]), explanation=False)


def test_control_characters_cannot_break_an_upload(admin):
    t = "1. Is\x00 this\x07 fine?\n(a) p\x00\n(b) q\nAnswer: a"
    r = admin.upload("p.txt", t.encode())
    assert r.status_code == 200, r.text
    q = admin.questions(r.json()["exam_id"])[0]
    assert q["text"] == "Is this fine?" and q["options"][0]["text"] == "p"
    x = 'Question,A,B,Answer\n"Is\x00 it?",p,q,A\n'
    assert admin.upload("p.csv", x.encode(), replace="true").status_code == 200
