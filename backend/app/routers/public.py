"""Student-facing examination API.

Flow: register (name + one of 8 class/subject-language combos) -> warning page
-> confirm (starts the timer) -> exam with ALL questions of that paper and
instant correct/incorrect feedback -> submit -> report."""
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session, joinedload

from ..models import Exam, ExamSession, Question, StudentAnswer, iso_z, utcnow
from ..schemas import AnswerIn, SessionCreateIn, VALID_COMBOS
from ..db import get_db
from ..services import scoring
from ..services.report_pdf import build_report_pdf
from ..settings import get_float, get_int

router = APIRouter(prefix="/api/public", tags=["public"])


def _published_exam(db: Session, class_subject: str, language: str) -> Exam | None:
    return (
        db.query(Exam)
        .filter(
            Exam.status == "published",
            Exam.class_subject == class_subject,
            Exam.language == language,
        )
        .order_by(Exam.published_at.desc(), Exam.id.desc())
        .first()
    )


def get_session_or_404(db: Session, token: str) -> ExamSession:
    session = db.query(ExamSession).filter(ExamSession.token == token).first()
    if not session:
        raise HTTPException(status_code=404, detail="Examination session not found")
    return session


def _remaining(session: ExamSession) -> int | None:
    if not session.expires_at or session.status != "active":
        return None
    delta = session.expires_at - utcnow()
    return max(0, int(delta.total_seconds()))


def serialize_session(db: Session, session: ExamSession) -> dict:
    total = db.query(Question).filter(Question.exam_id == session.exam_id).count()
    answered = (
        db.query(StudentAnswer)
        .filter(StudentAnswer.session_id == session.id, StudentAnswer.option_id.isnot(None))
        .count()
    )
    exam = session.exam
    return {
        "token": session.token,
        "student_name": session.student_name,
        "standard": session.standard,
        "section": session.section,
        "class_subject": session.class_subject,
        "language": session.language,
        "status": session.status,
        "started_at": iso_z(session.started_at),
        "expires_at": iso_z(session.expires_at),
        "submitted_at": iso_z(session.submitted_at),
        "auto_submitted": session.auto_submitted,
        "answered_count": answered,
        "total_questions": total,
        "remaining_seconds": _remaining(session),
        "duration_minutes": exam.duration_minutes or get_int(db, "duration_default", 30),
        "exam_title": exam.title,
        "exam_subject": exam.subject or "",
    }


def _auto_submit_if_expired(db: Session, session: ExamSession) -> bool:
    if session.status == "active" and session.expires_at and utcnow() >= session.expires_at:
        scoring.evaluate_session(db, session, from_expiry=True)
        return True
    return False


@router.get("/exam-info")
def exam_info(db: Session = Depends(get_db)):
    """All published papers grouped by the 8 class/subject-language combos."""
    exams = db.query(Exam).filter(Exam.status == "published").all()
    combos: dict[str, dict] = {}
    for exam in exams:
        key = f"{exam.class_subject}-{exam.language}"
        info = {
            "title": exam.title,
            "subject": exam.subject or "",
            "question_count": db.query(Question).filter(Question.exam_id == exam.id).count(),
            "duration_minutes": exam.duration_minutes or None,
        }
        if key not in combos:
            combos[key] = info
    return {"available": bool(combos), "combos": combos, "valid_keys": list(VALID_COMBOS)}


@router.post("/session")
def create_session(payload: SessionCreateIn, db: Session = Depends(get_db)):
    class_subject, language = payload.exam_key.rsplit("-", 1)
    exam = _published_exam(db, class_subject, language)
    if not exam:
        raise HTTPException(
            status_code=400,
            detail="No question paper has been published for this class/subject and language yet. Please contact the administrator.",
        )
    session = ExamSession(
        token=uuid.uuid4().hex,
        student_name=payload.student_name,
        standard=payload.standard,
        section=payload.section,
        exam_id=exam.id,
        class_subject=class_subject,
        language=language,
    )
    db.add(session)
    db.commit()
    return serialize_session(db, session)


@router.get("/session/{token}")
def get_my_session(token: str, db: Session = Depends(get_db)):
    session = get_session_or_404(db, token)
    _auto_submit_if_expired(db, session)
    return serialize_session(db, session)


@router.post("/session/{token}/begin")
def begin_exam(token: str, db: Session = Depends(get_db)):
    """Called when the student clicks Confirm on the warning page — starts the timer."""
    session = get_session_or_404(db, token)
    if session.status == "submitted":
        raise HTTPException(status_code=409, detail="This examination has already been submitted.")
    if not session.started_at:
        exam = session.exam
        minutes = exam.duration_minutes or get_int(db, "duration_default", 30)
        now = utcnow()
        session.started_at = now
        session.expires_at = now + timedelta(minutes=minutes)
        # per-session shuffled question order (admin-decided shuffle mode)
        if (exam.shuffle_mode or "none") in {"questions", "both"}:
            import random

            ids = [
                row[0]
                for row in db.query(Question.id)
                .filter(Question.exam_id == session.exam_id)
                .order_by(Question.order_index, Question.id)
                .all()
            ]
            random.shuffle(ids)
            session.question_order = ids
        db.commit()
    return {"ok": True, **serialize_session(db, session)}


@router.get("/session/{token}/questions")
def get_questions(token: str, db: Session = Depends(get_db)):
    session = get_session_or_404(db, token)
    if session.status == "submitted":
        report = db.query(scoring.StudentReport).filter_by(session_id=session.id).first()
        return {"submitted": True, "report": scoring.serialize_full_report(db, report)}
    expired = _auto_submit_if_expired(db, session)
    if expired:
        return {"expired": True, "report": scoring.serialize_full_report(db, session.report)}

    if not session.started_at:  # safety net — begin was skipped
        minutes = session.exam.duration_minutes or get_int(db, "duration_default", 30)
        now = utcnow()
        session.started_at = now
        session.expires_at = now + timedelta(minutes=minutes)
        db.commit()

    questions = (
        db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.exam_id == session.exam_id)
        .order_by(Question.order_index, Question.id)
        .all()
    )

    # ---- per-session shuffle (mode decided by the admin on the paper) -------
    # question order comes from the session (set at begin); options are shuffled
    # deterministically per (session, question) so refreshes keep the same view.
    mode = session.exam.shuffle_mode or "none"
    if session.question_order:
        qmap = {q.id: q for q in questions}
        questions = [qmap[qid] for qid in session.question_order if qid in qmap] + [
            q for q in questions if q.id not in set(session.question_order)
        ]

    import hashlib

    def _stable_option_key(qid: int, label: str) -> int:
        digest = hashlib.sha256(f"{session.token}:{qid}:{label}".encode()).digest()
        return int.from_bytes(digest[:8], "big")

    saved = {
        a.question_id: {"option_id": a.option_id, "marked": a.marked}
        for a in session.answers
    }
    return {
        "expired": False,
        "submitted": False,
        "questions": [
            {
                "id": q.id,
                "display_number": q.display_number,
                "text": q.text,
                "topic": q.topic or "",
                "marks": q.marks,
                "options": [
                    {"id": o.id, "label": o.label, "text": o.text, "is_correct": o.is_correct}
                    for o in (
                        sorted(
                            q.options,
                            key=lambda o: _stable_option_key(q.id, o.label),
                        )
                        if mode in {"options", "both"}
                        else q.options
                    )
                ],
            }
            for q in questions
        ],
        "saved": saved,
        "started_at": iso_z(session.started_at),
        "expires_at": iso_z(session.expires_at),
        "remaining_seconds": _remaining(session),
    }


@router.post("/session/{token}/answer")
def save_answer(token: str, payload: AnswerIn, db: Session = Depends(get_db)):
    session = get_session_or_404(db, token)
    if session.status == "submitted":
        raise HTTPException(status_code=409, detail="Examination already submitted; answers are locked.")
    expired = _auto_submit_if_expired(db, session)
    if expired:
        return {"expired": True}

    question = (
        db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.id == payload.question_id, Question.exam_id == session.exam_id)
        .first()
    )
    if not question:
        raise HTTPException(status_code=403, detail="This question is not part of your examination.")
    option_id = None
    if payload.option_id is not None:
        option = next((o for o in question.options if o.id == payload.option_id), None)
        if not option:
            raise HTTPException(status_code=400, detail="Invalid option for this question.")
        option_id = option.id

    answer = db.query(StudentAnswer).filter_by(session_id=session.id, question_id=question.id).first()
    if not answer:
        answer = StudentAnswer(session_id=session.id, question_id=question.id)
        db.add(answer)
    else:
        # LOCK: once an option is selected it can never be changed (only the
        # same option may be re-saved — idempotent; marking stays allowed).
        if answer.option_id is not None and option_id is not None and answer.option_id != option_id:
            locked_correct = next((o for o in question.options if o.id == answer.option_id), None)
            raise HTTPException(
                status_code=409,
                detail=(
                    "Your answer is locked — the first option you selected stands."
                    + (
                        f" It was ({locked_correct.label.upper()}) {locked_correct.text}"
                        if locked_correct
                        else ""
                    )
                ),
            )
    answer.option_id = option_id if option_id is not None else answer.option_id
    answer.marked = payload.marked
    db.commit()

    # instant on-spot feedback
    correct_option = next((o for o in question.options if o.is_correct), None)
    selected = next((o for o in question.options if o.id == option_id), None)
    feedback = {}
    if correct_option is None:
        feedback = {"correct_label": None, "is_correct": None, "key_missing": True}
    else:
        feedback = {
            "correct_label": correct_option.label,
            "correct_text": correct_option.text,
            "is_correct": (selected is not None and selected.id == correct_option.id),
        }
    return {
        "ok": True,
        "remaining_seconds": _remaining(session),
        **feedback,
    }


@router.post("/session/{token}/submit")
def submit(token: str, db: Session = Depends(get_db)):
    session = get_session_or_404(db, token)
    if session.status == "submitted":
        report = db.query(scoring.StudentReport).filter_by(session_id=session.id).first()
        return {"status": "submitted", "report_summary": _summary(report)}
    _auto_submit_if_expired(db, session)
    expired = session.status == "submitted"
    report = scoring.evaluate_session(db, session, from_expiry=expired)
    return {
        "status": "submitted",
        "auto_submitted": session.auto_submitted,
        "report_summary": _summary(report),
    }


def _summary(report) -> dict:
    session = report.session
    return {
        "session_token": session.token,
        "student_name": session.student_name,
        "exam_title": session.exam.title,
        "class_subject": session.class_subject,
        "language": session.language,
        "standard": session.standard,
        "section": session.section,
        "submitted_at": iso_z(session.submitted_at),
        "total_questions": report.total_questions,
        "correct": report.correct,
        "incorrect": report.incorrect,
        "unanswered": report.unanswered + report.key_missing,
        "total_marks": report.total_marks,
        "marks_obtained": report.marks_obtained,
        "percentage": report.percentage,
        "accuracy": report.accuracy,
        "duration_seconds": report.duration_seconds,
        "performance_level": report.performance_level,
    }


@router.get("/session/{token}/report")
def get_report(token: str, db: Session = Depends(get_db)):
    session = get_session_or_404(db, token)
    if session.status != "submitted":
        raise HTTPException(status_code=400, detail="Examination has not been submitted yet.")
    report = db.query(scoring.StudentReport).filter_by(session_id=session.id).first()
    return scoring.serialize_full_report(db, report)


@router.get("/session/{token}/report/pdf")
def report_pdf(token: str, db: Session = Depends(get_db)):
    session = get_session_or_404(db, token)
    if session.status != "submitted":
        raise HTTPException(status_code=400, detail="Examination has not been submitted yet.")
    report = db.query(scoring.StudentReport).filter_by(session_id=session.id).first()
    data = scoring.serialize_full_report(db, report)
    pdf = build_report_pdf(data)
    safe_name = "".join(ch for ch in session.student_name if ch.isalnum() or ch in "-_ ").strip() or "student"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="report_{safe_name}.pdf"'},
    )
