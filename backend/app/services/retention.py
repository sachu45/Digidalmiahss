"""Per-paper retention of student reports.

When a paper has RETENTION_LIMIT submitted reports, every report of that paper
is copied into student_reports_backup (same database) and then removed from
student_reports. Sessions and answers are kept. Counts are per exam_id, so each
paper starts again from zero after a purge."""
import logging

from sqlalchemy import func, insert
from sqlalchemy.orm import Session

from ..models import ExamSession, StudentReport, StudentReportBackup

log = logging.getLogger("uvicorn.error")

RETENTION_LIMIT = 100


def purge_after_submit(db: Session, exam_id: int) -> None:
    """Run once a submission has been saved and its summary built. A failure
    here never affects the student: the reports simply stay until the next try."""
    try:
        purge_full_paper(db, exam_id)
    except Exception:
        db.rollback()
        log.exception("retention: could not back up reports of exam %s", exam_id)


def purge_full_paper(db: Session, exam_id: int) -> int:
    """Back up and remove the reports of `exam_id` once the paper holds
    RETENTION_LIMIT of them. Returns how many reports were moved (0 if none)."""
    count = (
        db.query(func.count(StudentReport.id))
        .join(ExamSession, ExamSession.id == StudentReport.session_id)
        .filter(ExamSession.exam_id == exam_id)
        .scalar()
    ) or 0
    if count < RETENTION_LIMIT:
        return 0

    reports = (
        db.query(StudentReport)
        .join(ExamSession, ExamSession.id == StudentReport.session_id)
        .filter(ExamSession.exam_id == exam_id)
        .all()
    )
    columns = [c.name for c in StudentReport.__table__.columns if c.name not in ("id", "created_at")]
    rows = [
        {
            **{name: getattr(r, name) for name in columns},
            "original_id": r.id,
            "exam_id": exam_id,
            "report_created_at": r.created_at,
        }
        for r in reports
    ]
    # Copy and remove in one transaction: a report is never in neither table.
    db.execute(insert(StudentReportBackup), rows)
    db.query(StudentReport).filter(StudentReport.id.in_([r.id for r in reports])).delete(synchronize_session=False)
    db.commit()
    log.info("retention: moved %d reports of exam %s to the backup table", len(rows), exam_id)
    return len(rows)
