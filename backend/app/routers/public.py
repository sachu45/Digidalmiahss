"""Student-facing examination API.

Flow: register (name + one of 8 class/subject-language combos) -> warning page
-> confirm (starts the timer) -> exam with ALL questions of that paper and
instant correct/incorrect feedback -> submit -> report."""
import hashlib
import hmac
import random
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import and_, func
from sqlalchemy.orm import Session, joinedload

from ..models import Exam, ExamSession, Question, QuestionOption, StudentAnswer, StudentReport, iso_z, utcnow
from ..schemas import AnswerIn, AnswersIn, SessionCreateIn, VALID_COMBOS
from ..config import SECRET_KEY
from ..db import get_db
from ..services import retention, scoring
from ..services.report_pdf import build_report_pdf
from ..settings import get_int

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
        "subject_code": exam.subject_code,
    }


def _auto_submit_if_expired(db: Session, session: ExamSession) -> bool:
    if session.status == "active" and session.expires_at and utcnow() >= session.expires_at:
        scoring.evaluate_session(db, session, from_expiry=True)
        retention.purge_after_submit(db, session.exam_id)
        return True
    return False


@router.get("/exam-info")
def exam_info(response: Response, db: Session = Depends(get_db)):
    """All published papers grouped by the 8 class/subject-language combos."""
    # a whole class waiting on the start page costs one query every 5 seconds
    response.headers["Cache-Control"] = "public, max-age=0, s-maxage=5"
    # newest first, so the paper described here is the one _published_exam serves
    exams = (
        db.query(Exam).filter(Exam.status == "published").order_by(Exam.published_at.desc(), Exam.id.desc()).all()
    )
    counts = dict(
        db.query(Question.exam_id, func.count(Question.id))
        .join(Exam, Exam.id == Question.exam_id)
        .filter(Exam.status == "published")
        .group_by(Question.exam_id)
        .all()
    )
    default_minutes = get_int(db, "duration_default", 30)
    combos: dict[str, dict] = {}
    for exam in exams:
        key = f"{exam.class_subject}-{exam.language}"
        info = {
            "title": exam.title,
            "subject": exam.subject or "",
            "question_count": counts.get(exam.id, 0),
            "duration_minutes": exam.duration_minutes or default_minutes,
            "subject_code": exam.subject_code,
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


def _start(db: Session, session: ExamSession) -> None:
    """Start the clock once. Row-locked so two taps cannot restart it."""
    db.refresh(session, with_for_update=True)
    if session.started_at:
        db.commit()
        return
    exam = session.exam
    now = utcnow()
    session.started_at = now
    session.expires_at = now + timedelta(minutes=exam.duration_minutes or get_int(db, "duration_default", 30))
    # per-session shuffled question order (admin-decided shuffle mode)
    if (exam.shuffle_mode or "none") in {"questions", "both"}:
        ids = [
            qid
            for (qid,) in db.query(Question.id)
            .filter(Question.exam_id == session.exam_id)
            .order_by(Question.order_index, Question.id)
        ]
        random.shuffle(ids)
        session.question_order = ids
    db.commit()


@router.post("/session/{token}/begin")
def begin_exam(token: str, db: Session = Depends(get_db)):
    """Called when the student clicks Confirm on the warning page — starts the timer."""
    session = get_session_or_404(db, token)
    if session.status == "submitted":
        raise HTTPException(status_code=409, detail="This examination has already been submitted.")
    _start(db, session)
    return {"ok": True, **serialize_session(db, session)}


@router.get("/session/{token}/questions")
def get_questions(token: str, db: Session = Depends(get_db)):
    session = get_session_or_404(db, token)
    if _auto_submit_if_expired(db, session):
        return {"expired": True}
    if session.status == "submitted":
        return {"submitted": True}

    if not session.started_at:  # safety net — begin was skipped
        _start(db, session)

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
        rank = {qid: i for i, qid in enumerate(session.question_order)}
        questions.sort(key=lambda q: rank.get(q.id, len(rank)))  # stable: new questions go last

    def _stable_option_key(qid: int, label: str) -> int:
        digest = hashlib.sha256(f"{session.token}:{qid}:{label}".encode()).digest()
        return int.from_bytes(digest[:8], "big")

    saved = {
        a.question_id: {"option_id": a.option_id, "marked": a.marked}
        for a in session.answers
    }
    # The correct option is revealed only once a question is answered (and
    # thereby locked). It must never be in the page before that.
    answered = {qid for qid, a in saved.items() if a["option_id"] is not None}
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
                **({"explanation": q.explanation} if q.id in answered and q.explanation else {}),
                "options": [
                    {
                        "id": o.id,
                        "label": o.label,
                        "text": o.text,
                        **({"is_correct": o.is_correct} if q.id in answered else {}),
                    }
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


def _paper_key(exam: Exam) -> str:
    """Version plus signature. The address of a paper cannot be guessed; a
    student learns it only once their own clock is running."""
    signature = hmac.new(SECRET_KEY.encode(), f"paper:{exam.id}:{exam.content_version}".encode(), hashlib.sha256)
    return f"{exam.content_version}-{signature.hexdigest()[:32]}"


@router.get("/paper/{exam_id}/{key}")
def get_paper(exam_id: int, key: str, response: Response, db: Session = Depends(get_db)):
    """The questions of a paper, the same for every student and without any hint
    of the correct options. The content behind one address never changes, so the
    CDN answers for the whole class and each phone downloads it once."""
    exam = db.get(Exam, exam_id)
    if not exam or not hmac.compare_digest(key.encode(), _paper_key(exam).encode()):
        raise HTTPException(status_code=404, detail="This paper has changed. Please reload.")
    questions = (
        db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.exam_id == exam_id)
        .order_by(Question.order_index, Question.id)
        .all()
    )
    response.headers["Cache-Control"] = "public, max-age=604800, s-maxage=604800, immutable"
    return {
        "questions": [
            {
                "id": q.id,
                "display_number": q.display_number,
                "text": q.text,
                "topic": q.topic or "",
                "marks": q.marks,
                "options": [{"id": o.id, "label": o.label, "text": o.text} for o in q.options],
            }
            for q in questions
        ]
    }


@router.get("/session/{token}/state")
def get_state(token: str, db: Session = Depends(get_db)):
    """Everything about one student's sitting except the questions themselves:
    small, and the only thing a phone asks for when the exam is reloaded."""
    session = get_session_or_404(db, token)
    expired = _auto_submit_if_expired(db, session)
    if not expired and session.status != "submitted" and not session.started_at:
        _start(db, session)  # safety net — begin was skipped
    info = serialize_session(db, session)
    if session.status == "submitted":
        return {"session": info}
    answered = [a.question_id for a in session.answers if a.option_id is not None]
    checked = (
        db.query(Question.id, Question.explanation, QuestionOption.id)
        .outerjoin(QuestionOption, and_(QuestionOption.question_id == Question.id, QuestionOption.is_correct.is_(True)))
        .filter(Question.id.in_(answered))
        .all()
        if answered
        else []
    )
    exam = session.exam
    return {
        "session": info,
        "paper": f"/public/paper/{exam.id}/{_paper_key(exam)}",
        "question_order": session.question_order,
        "shuffle_options": exam.shuffle_mode in {"options", "both"},
        "saved": {a.question_id: {"option_id": a.option_id, "marked": a.marked} for a in session.answers},
        # only for answered (and thereby locked) questions
        "feedback": {qid: {"correct_option_id": oid, "explanation": why or ""} for qid, why, oid in checked},
        "remaining_seconds": info["remaining_seconds"],
    }


def _open_session(db: Session, token: str) -> tuple[ExamSession, bool]:
    """(session, expired). Locks the session row, so answers and the final
    submission of one student are always processed one after the other."""
    session = db.query(ExamSession).filter(ExamSession.token == token).with_for_update().first()
    if not session:
        raise HTTPException(status_code=404, detail="Examination session not found")
    return session, _auto_submit_if_expired(db, session)


def _store_answer(session: ExamSession, question: Question, payload: AnswerIn, existing: StudentAnswer | None, db: Session) -> dict:
    """Save one answer and return its feedback. Raises for invalid options and
    for attempts to change a locked answer."""
    option_id = None
    if payload.option_id is not None:
        option = next((o for o in question.options if o.id == payload.option_id), None)
        if not option:
            raise HTTPException(status_code=400, detail="Invalid option for this question.")
        option_id = option.id

    if not existing:
        existing = StudentAnswer(session_id=session.id, question_id=question.id)
        db.add(existing)
    elif existing.option_id is not None and option_id is not None and existing.option_id != option_id:
        # LOCK: once an option is selected it can never be changed (only the
        # same option may be re-saved — idempotent; marking stays allowed).
        first = next((o for o in question.options if o.id == existing.option_id), None)
        raise HTTPException(
            status_code=409,
            detail="Your answer is locked — the first option you selected stands."
            + (f" It was ({first.label.upper()}) {first.text}" if first else ""),
        )
    existing.option_id = option_id if option_id is not None else existing.option_id
    existing.marked = payload.marked

    if existing.option_id is None:  # only marked for review — reveal nothing
        return {"option_id": None, "correct_option_id": None, "is_correct": None}
    correct = next((o for o in question.options if o.is_correct), None)
    if correct is None:
        return {
            "option_id": existing.option_id,
            "correct_option_id": None,
            "correct_label": None,
            "is_correct": None,
            "key_missing": True,
        }
    return {
        "option_id": existing.option_id,
        "correct_option_id": correct.id,
        "correct_label": correct.label,
        "correct_text": correct.text,
        "is_correct": existing.option_id == correct.id,
        "explanation": question.explanation or "",
    }


@router.post("/session/{token}/answer")
def save_answer(token: str, payload: AnswerIn, db: Session = Depends(get_db)):
    session, expired = _open_session(db, token)
    if expired:
        return {"expired": True}
    if session.status == "submitted":
        raise HTTPException(status_code=409, detail="Examination already submitted; answers are locked.")
    question = (
        db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.id == payload.question_id, Question.exam_id == session.exam_id)
        .first()
    )
    if not question:
        raise HTTPException(status_code=403, detail="This question is not part of your examination.")
    existing = db.query(StudentAnswer).filter_by(session_id=session.id, question_id=question.id).first()
    feedback = _store_answer(session, question, payload, existing, db)
    db.commit()
    return {"ok": True, "remaining_seconds": _remaining(session), **feedback}


def _store_many(db: Session, session: ExamSession, answers: list[AnswerIn]) -> list[dict]:
    """Per-question result list; one bad entry never blocks the others."""
    ids = {a.question_id for a in answers}
    questions = {
        q.id: q
        for q in db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.exam_id == session.exam_id, Question.id.in_(ids))
    }
    saved = {
        a.question_id: a
        for a in db.query(StudentAnswer).filter(StudentAnswer.session_id == session.id, StudentAnswer.question_id.in_(ids))
    }
    results = []
    for item in {a.question_id: a for a in answers}.values():
        question = questions.get(item.question_id)
        if question is None:
            results.append({"question_id": item.question_id, "ok": False, "detail": "Not part of your examination."})
            continue
        current = saved.get(question.id)
        try:
            results.append({"question_id": question.id, "ok": True, **_store_answer(session, question, item, current, db)})
        except HTTPException as exc:
            locked = current.option_id if current else None
            results.append({"question_id": question.id, "ok": False, "detail": exc.detail, "option_id": locked})
    return results


@router.post("/session/{token}/answers")
def save_answers(token: str, payload: AnswersIn, db: Session = Depends(get_db)):
    """Sync answers picked while the phone had no connection. Safe to repeat."""
    session, expired = _open_session(db, token)
    if expired:
        return {"expired": True, "results": []}
    if session.status == "submitted":
        raise HTTPException(status_code=409, detail="Examination already submitted; answers are locked.")
    results = _store_many(db, session, payload.answers) if payload.answers else []
    db.commit()
    return {"ok": True, "remaining_seconds": _remaining(session), "results": results}


@router.post("/session/{token}/submit")
def submit(token: str, payload: AnswersIn | None = None, db: Session = Depends(get_db)):
    """Final submission. Answers still waiting on the phone travel in the same
    request, so they are stored and scored together or not at all."""
    session, expired = _open_session(db, token)
    if session.status != "submitted" and payload and payload.answers:
        _store_many(db, session, payload.answers)
        db.flush()
        db.expire(session, ["answers"])
    report = scoring.evaluate_session(db, session, from_expiry=expired)
    result = {
        "status": "submitted",
        "auto_submitted": session.auto_submitted,
        "report_summary": _summary(report),
    }
    retention.purge_after_submit(db, session.exam_id)  # after the summary: it may remove this report
    return result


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


RETIRED_DETAIL = "This report is no longer kept online: the paper reached its retention limit."


@router.get("/session/{token}/report")
def get_report(token: str, db: Session = Depends(get_db)):
    session = get_session_or_404(db, token)
    if session.status != "submitted":
        raise HTTPException(status_code=400, detail="Examination has not been submitted yet.")
    report = db.query(StudentReport).filter_by(session_id=session.id).first()
    if not report:
        raise HTTPException(status_code=404, detail=RETIRED_DETAIL)
    return scoring.serialize_full_report(db, report)


@router.get("/session/{token}/report/pdf")
def report_pdf(token: str, db: Session = Depends(get_db)):
    session = get_session_or_404(db, token)
    if session.status != "submitted":
        raise HTTPException(status_code=400, detail="Examination has not been submitted yet.")
    report = db.query(StudentReport).filter_by(session_id=session.id).first()
    if not report:
        raise HTTPException(status_code=404, detail=RETIRED_DETAIL)
    data = scoring.serialize_full_report(db, report)
    pdf = build_report_pdf(data)
    safe_name = "".join(ch for ch in session.student_name if ch.isalnum() or ch in "-_ ").strip() or "student"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="report_{safe_name}.pdf"',
            "Cache-Control": "private, max-age=3600",  # a second tap reuses the phone's copy
        },
    )
