"""Deterministic evaluation and report serialization.

Scoring NEVER uses AI. Correctness comes exclusively from the stored
answer key (QuestionOption.is_correct set from AnswerKeyEntry)."""
from sqlalchemy.orm import Session, joinedload

from ..models import (  # noqa: F401
    ExamSession,
    Question,
    StudentAnswer,
    StudentReport,
    iso_z,
    utcnow,
)
from ..settings import get_float


def performance_level(percentage: float) -> str:
    if percentage >= 80:
        return "Excellent"
    if percentage >= 60:
        return "Good"
    if percentage >= 40:
        return "Average"
    return "Needs Improvement"


def _topic_stats(questions, answers: dict[int, StudentAnswer]) -> list[dict]:
    stats: dict[str, dict] = {}
    for q in questions:
        topic = (q.topic or "").strip() or "General"
        correct_opt = next((o for o in q.options if o.is_correct), None)
        sa = answers.get(q.id)
        if correct_opt is None or sa is None or sa.option_id is None:
            continue
        s = stats.setdefault(topic, {"topic": topic, "correct": 0, "total": 0})
        s["total"] += 1
        if sa.option_id == correct_opt.id:
            s["correct"] += 1
    out = []
    for s in stats.values():
        s["accuracy"] = round(s["correct"] * 100.0 / s["total"], 1) if s["total"] else 0.0
        out.append(s)
    out.sort(key=lambda s: (-s["accuracy"], s["topic"]))
    return out


def evaluate_session(db: Session, session: ExamSession, *, from_expiry: bool = False) -> StudentReport:
    # Serialise a double-tapped Submit (or Submit racing the timer): the second
    # request waits for the first and then returns the same stored report.
    db.refresh(session, with_for_update=True)
    if session.status == "submitted":
        existing = db.query(StudentReport).filter_by(session_id=session.id).first()
        assert existing  # submitted sessions always have a report
        return existing

    marks_per_question = get_float(db, "marks_per_question", 1.0)
    questions = (
        db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.exam_id == session.exam_id)
        .order_by(Question.order_index, Question.id)
        .all()
    )
    answers = {a.question_id: a for a in session.answers}

    correct = incorrect = unanswered = key_missing = 0
    marks_total = 0.0
    marks_got = 0.0
    for q in questions:
        marks_total += q.marks if q.marks else marks_per_question
        correct_opt = next((o for o in q.options if o.is_correct), None)
        sa = answers.get(q.id)
        if correct_opt is None:
            key_missing += 1
            continue
        if sa is None or sa.option_id is None:
            unanswered += 1
        elif sa.option_id == correct_opt.id:
            correct += 1
            marks_got += q.marks if q.marks else marks_per_question
        else:
            incorrect += 1

    strong: list[dict] = []
    weak: list[dict] = []
    for s in _topic_stats(questions, answers):
        if s["total"] and s["accuracy"] >= 70:
            strong.append(s)
        elif s["total"] and s["accuracy"] < 60:
            weak.append(s)

    now = utcnow()
    start = session.started_at
    end_limit = session.expires_at
    if start:
        duration = (end_limit if (from_expiry and end_limit) else now) - start
        duration_seconds = max(0, int(duration.total_seconds()))
        if end_limit:
            duration_seconds = min(duration_seconds, int((end_limit - start).total_seconds()))
    else:
        duration_seconds = 0

    total = len(questions)
    percentage = round(marks_got * 100.0 / marks_total, 2) if marks_total > 0 else 0.0
    attempted = correct + incorrect
    accuracy = round(correct * 100.0 / attempted, 2) if attempted else 0.0

    report = db.query(StudentReport).filter_by(session_id=session.id).first()
    if not report:
        report = StudentReport(session_id=session.id)
        db.add(report)
    report.student_name = session.student_name
    report.class_subject = session.class_subject
    report.language = session.language
    report.standard = session.standard
    report.section = session.section
    report.total_questions = total
    report.correct = correct
    report.incorrect = incorrect
    report.unanswered = unanswered
    report.key_missing = key_missing
    report.total_marks = round(marks_total, 2)
    report.marks_obtained = round(marks_got, 2)
    report.percentage = percentage
    report.accuracy = accuracy
    report.duration_seconds = duration_seconds
    report.performance_level = performance_level(percentage)
    report.strong_topics = strong[:6]
    report.weak_topics = weak[:6]

    session.status = "submitted"
    session.submitted_at = now
    if from_expiry:
        session.auto_submitted = True
    db.commit()
    return report


def question_analysis(questions, answers: dict[int, StudentAnswer]) -> list[dict]:
    rows = []
    for q in questions:
        correct_opt = next((o for o in q.options if o.is_correct), None)
        sa = answers.get(q.id)
        sel = next((o for o in q.options if o.id == sa.option_id), None) if sa else None
        if correct_opt is None:
            result = "key_missing"
        elif sa is None or sa.option_id is None:
            result = "unanswered"
        elif sa.option_id == correct_opt.id:
            result = "correct"
        else:
            result = "incorrect"
        rows.append(
            {
                "question_id": q.id,
                "display_number": q.display_number,
                "question": q.text,
                "topic": q.topic or "",
                "marks": q.marks,
                "student_label": sel.label if sel else None,
                "student_text": sel.text if sel else None,
                "correct_label": correct_opt.label if correct_opt else None,
                "correct_text": correct_opt.text if correct_opt else None,
                "result": result,
            }
        )
    return rows


def serialize_full_report(db: Session, report: StudentReport) -> dict:
    session = (
        db.query(ExamSession)
        .options(
            joinedload(ExamSession.exam),
            joinedload(ExamSession.answers).joinedload(StudentAnswer.option),
        )
        .filter(ExamSession.id == report.session_id)
        .first()
    )
    exam = session.exam
    questions = (
        db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.exam_id == session.exam_id)
        .order_by(Question.order_index, Question.id)
        .all()
    )
    answers = {a.question_id: a for a in session.answers}
    return {
        "session_token": session.token,
        "student_name": report.student_name,
        "exam_id": exam.id,
        "exam_title": exam.title,
        "exam_subject": exam.subject or "",
        "class_subject": report.class_subject,
        "subject_code": exam.subject_code,
        "language": report.language,
        "standard": report.standard,
        "section": report.section,
        "exam_date": iso_z(session.created_at),
        "submitted_at": iso_z(session.submitted_at),
        "total_questions": report.total_questions,
        "correct": report.correct,
        "incorrect": report.incorrect,
        "unanswered": report.unanswered,
        "key_missing": report.key_missing,
        "total_marks": report.total_marks,
        "marks_obtained": report.marks_obtained,
        "percentage": report.percentage,
        "accuracy": report.accuracy,
        "duration_seconds": report.duration_seconds,
        "performance_level": report.performance_level,
        "strong_topics": report.strong_topics or [],
        "weak_topics": report.weak_topics or [],
        "question_analysis": question_analysis(questions, answers),
    }
