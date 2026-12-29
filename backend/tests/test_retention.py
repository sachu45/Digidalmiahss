"""Per-paper retention: the 100th submitted report of a paper moves every report
of that paper to student_reports_backup, inside the same database."""
import datasets as ds

from app.models import ExamSession, StudentReport, StudentReportBackup
from app.services.retention import RETENTION_LIMIT
from test_exam import Student, publish


def submit_students(admin, client, exam_subject, n, prefix):
    last = None
    for i in range(n):
        s = Student(client, exam_subject, name=f"{prefix}{i}")
        last = s.submit().json()
    return last


def test_limit_is_one_hundred_per_paper():
    assert RETENTION_LIMIT == 100


def test_ninety_nine_reports_are_kept(admin, client, db):
    publish(admin, 5)
    submit_students(admin, client, "11th-commerce", RETENTION_LIMIT - 1, "a")
    assert db.query(StudentReport).count() == RETENTION_LIMIT - 1
    assert db.query(StudentReportBackup).count() == 0


def test_hundredth_report_moves_all_of_the_paper(admin, client, db):
    e, _ = publish(admin, 5)
    last = submit_students(admin, client, "11th-commerce", RETENTION_LIMIT, "b")

    # the hundredth student still receives their summary
    assert last["status"] == "submitted" and last["report_summary"]["student_name"] == "b99"

    assert db.query(StudentReport).count() == 0
    backed = db.query(StudentReportBackup).all()
    assert len(backed) == RETENTION_LIMIT
    assert {b.exam_id for b in backed} == {e}
    assert all(b.report_created_at is not None and b.original_id for b in backed)
    # sessions are kept, so the students are still known
    assert db.query(ExamSession).filter(ExamSession.exam_id == e).count() == RETENTION_LIMIT


def test_retired_report_is_explained_not_a_server_error(admin, client, db):
    publish(admin, 5)
    s = Student(client, "11th-commerce", name="late")
    s.submit()
    token = s.base
    submit_students(admin, client, "11th-commerce", RETENTION_LIMIT - 1, "c")  # completes the paper
    r = client.get(token + "/report")
    assert r.status_code == 404 and "retention limit" in r.json()["detail"]
    assert client.get(token + "/report/pdf").status_code == 404
    session_id = db.query(ExamSession).filter_by(token=s.info["token"]).one().id
    assert admin.get(f"/students/report/{session_id}").status_code == 404


def test_counts_are_per_paper(admin, client, db):
    first, _ = publish(admin, 5, "11th-commerce")
    second, _ = publish(admin, 5, "12th-accountancy")
    submit_students(admin, client, "11th-commerce", RETENTION_LIMIT - 1, "d")
    submit_students(admin, client, "12th-accountancy", 3, "e")
    # the second paper has 3 reports; the first has 99 — nothing moves
    assert db.query(StudentReport).count() == RETENTION_LIMIT - 1 + 3
    assert db.query(StudentReportBackup).count() == 0


def test_count_starts_again_after_a_purge(admin, client, db):
    publish(admin, 5)
    submit_students(admin, client, "11th-commerce", RETENTION_LIMIT, "f")  # purged
    submit_students(admin, client, "11th-commerce", 2, "g")
    assert db.query(StudentReport).count() == 2
    assert db.query(StudentReportBackup).count() == RETENTION_LIMIT
