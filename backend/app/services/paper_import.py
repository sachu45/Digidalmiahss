"""Validation and all-or-nothing storage of an uploaded question paper.

`save_paper` stores the exam, questions, options and answer key in ONE
transaction, in batches, then reads everything back and compares it with what
was parsed. Any failure — a lost connection, a rejected row, a mismatch — rolls
the whole upload back, so a paper is either completely stored or not at all and
a retry can never create duplicates."""
import re
import unicodedata
from dataclasses import dataclass, field

from sqlalchemy import delete, insert, select, text
from sqlalchemy.orm import Session

from ..config import UPLOAD_BATCH_SIZE
from ..models import AnswerKeyEntry, Exam, ExamSession, Question, QuestionOption, utcnow
from .extract import MISSING_TEXT, ParsedQuestion

# Issues that make a question unusable for students until an admin edits it
BLOCKING = {"missing_text", "missing_options", "invalid_key", "missing_key"}


class DraftExists(Exception):
    def __init__(self, title: str):
        self.title = title


class VerificationError(RuntimeError):
    """What the database returned differs from what was uploaded."""


@dataclass
class SaveResult:
    exam_id: int
    inserted: int
    options: int
    verified: int
    matched: int
    archived_title: str = ""
    archived_sessions: int = 0


@dataclass
class Validation:
    questions: list[ParsedQuestion]  # what will be stored
    issues: list[dict] = field(default_factory=list)
    skipped_duplicates: int = 0


def _fold(s: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", s)).strip().casefold()


def apply_answer_key(questions: list[ParsedQuestion], entries: list[tuple[str, str]]) -> list[tuple[str, str, int | None]]:
    """Attach key entries to questions by number, in memory. The n-th entry for
    a number belongs to the n-th question carrying it, so a repeated number
    never overwrites the first question's answer.
    Returns [(number, label, question index | None)]."""
    by_number: dict[str, list[int]] = {}
    for i, q in enumerate(questions):
        by_number.setdefault(q.number.split(".")[0], []).append(i)
    used: dict[str, int] = {}
    out = []
    for number, label in entries:
        slot = used.get(number, 0)
        used[number] = slot + 1
        targets = by_number.get(number, [])
        idx = targets[slot] if slot < len(targets) else None
        if idx is not None and not questions[idx].answer_raw:
            questions[idx].answer, questions[idx].answer_raw = label, label
        out.append((number, label, idx))
    return out


def validate_questions(
    parsed: list[ParsedQuestion],
    *,
    invalid_keys: list[tuple[str, str]] = (),
    skip_duplicates: bool = True,
) -> Validation:
    result = Validation(questions=[])
    bad_keys = dict(invalid_keys)
    usual = max((len(q.options) for q in parsed), default=0)
    seen: dict[tuple, str] = {}
    seen_text: dict[str, str] = {}

    def issue(q: ParsedQuestion, code: str, message: str) -> None:
        result.issues.append(
            {"number": q.number, "code": code, "blocking": code in BLOCKING, "message": f"Question {q.number}: {message}"}
        )

    for q in parsed:
        text_ok = bool(q.text) and q.text != MISSING_TEXT
        sig = (_fold(q.text), tuple((k, _fold(v)) for k, v in sorted(q.options.items())))
        if text_ok and q.options and sig in seen:
            if skip_duplicates:
                result.skipped_duplicates += 1
                issue(q, "duplicate_skipped", f"identical to question {seen[sig]} — not imported again.")
                continue
            issue(q, "duplicate", f"identical to question {seen[sig]}.")
        elif text_ok and sig[0] in seen_text:
            issue(q, "same_text", f"same question text as question {seen_text[sig[0]]}, but different options.")
        if text_ok:
            seen.setdefault(sig, q.number)
            seen_text.setdefault(sig[0], q.number)

        if not text_ok:
            q.text = q.text or MISSING_TEXT
            issue(q, "missing_text", "question text is missing.")
        filled = {k: v for k, v in q.options.items() if v}
        if len(filled) < 2:
            issue(q, "missing_options", f"only {len(filled)} answer option(s) found." if filled else "no answer options found.")
        elif len(filled) < len(q.options) or len(filled) < min(usual, 4):
            gone = [k.upper() for k in "abcd"[: min(usual, 4)] if not q.options.get(k)]
            issue(q, "few_options", f"option {', '.join(gone)} is missing or empty." if gone else "an option is empty.")
        if q.answer and q.answer not in q.options:
            issue(q, "invalid_key", f"the answer key says ({q.answer.upper()}) but that option does not exist.")
            q.answer = None
        elif not q.answer:
            raw = q.answer_raw or bad_keys.get(q.number, "")
            if raw:
                issue(q, "invalid_key", f"answer key '{raw[:40]}' does not match any option.")
            else:
                issue(q, "missing_key", "no correct answer given.")
        if q.has_image:
            issue(q, "image", "contains a picture or object that cannot be imported.")
        if "(cid:" in q.text:
            issue(q, "unreadable", "some characters could not be read from the PDF font.")
        result.questions.append(q)

    numbers = sorted({int(n) for q in parsed if (n := q.number.split(".")[0]).isdigit()})
    if numbers:
        gaps = sorted(set(range(1, numbers[-1] + 1)) - set(numbers))
        if gaps:
            shown = ", ".join(map(str, gaps[:30])) + ("…" if len(gaps) > 30 else "")
            result.issues.append(
                {
                    "number": "",
                    "code": "number_gap",
                    "blocking": False,
                    "message": f"Question number(s) {shown} not found in the file — check that nothing is missing.",
                }
            )
    return result


def _batches(rows: list, size: int):
    for i in range(0, len(rows), size):
        yield rows[i : i + size]


def find_draft(db: Session) -> Exam | None:
    """The working draft. Empty, unused drafts (left behind by an earlier
    version of the upload engine) never count, so they cannot block uploads."""
    used = select(Question.id).where(Question.exam_id == Exam.id).exists()
    taken = select(ExamSession.id).where(ExamSession.exam_id == Exam.id).exists()
    return db.query(Exam).filter(Exam.status == "draft", used | taken).order_by(Exam.id.desc()).first()


def save_paper(
    db: Session,
    *,
    title: str,
    class_subject: str,
    language: str,
    filename: str,
    shuffle_mode: str,
    duration_minutes: int | None,
    default_marks: float,
    questions: list[ParsedQuestion],
    key_entries: list[tuple[str, str, int | None]],
    replace_draft: bool,
    batch_size: int = UPLOAD_BATCH_SIZE,
) -> SaveResult:
    now = utcnow()
    try:
        if db.get_bind().dialect.name == "postgresql":
            # Serialise uploads: a double-tapped button waits here, then sees
            # the first upload's draft instead of creating a second one.
            db.execute(text("SELECT pg_advisory_xact_lock(724001)"))
        archived_title, archived_sessions = "", 0
        draft = find_draft(db)
        if draft:
            if not replace_draft:
                raise DraftExists(draft.title)
            sessions = db.query(ExamSession).filter(ExamSession.exam_id == draft.id).count()
            if sessions:  # keep every session/report safe: archive, never delete
                draft.status = "archived"
                archived_title, archived_sessions = draft.title, sessions
            else:
                old = select(Question.id).where(Question.exam_id == draft.id).scalar_subquery()
                db.execute(delete(AnswerKeyEntry).where(AnswerKeyEntry.exam_id == draft.id))
                db.execute(delete(QuestionOption).where(QuestionOption.question_id.in_(old)))
                db.execute(delete(Question).where(Question.exam_id == draft.id))
                db.execute(delete(Exam).where(Exam.id == draft.id))
                db.expunge(draft)

        exam = Exam(
            title=title[:255],
            class_subject=class_subject,
            language=language,
            paper_filename=filename[:255],
            shuffle_mode=shuffle_mode,
            duration_minutes=duration_minutes,
        )
        db.add(exam)
        db.flush()

        ids: list[int] = []
        rows = [
            {
                "exam_id": exam.id,
                "display_number": q.number,
                "order_index": i,
                "text": q.text,
                "topic": q.topic,
                "marks": q.marks or default_marks,
                "source": "upload",
                "explanation": q.explanation,
                "created_at": now,
            }
            for i, q in enumerate(questions)
        ]
        stmt = insert(Question).returning(Question.id, sort_by_parameter_order=True)
        for batch in _batches(rows, batch_size):
            ids.extend(db.execute(stmt, batch).scalars())

        option_rows = [
            {"question_id": qid, "label": k, "text": v, "is_correct": k == q.answer}
            for qid, q in zip(ids, questions, strict=True)
            for k, v in sorted(q.options.items())
        ]
        for batch in _batches(option_rows, batch_size * 4):
            db.execute(insert(QuestionOption), batch)

        entry_rows = [
            {
                "exam_id": exam.id,
                "question_number": number,
                "answer_label": label,
                "source": "upload",
                "matched_question_id": ids[idx] if idx is not None else None,
                "created_at": now,
            }
            for number, label, idx in key_entries
        ]
        for batch in _batches(entry_rows, batch_size * 4):
            db.execute(insert(AnswerKeyEntry), batch)

        verified = _verify(db, exam.id, questions, default_marks)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return SaveResult(
        exam_id=exam.id,
        inserted=len(ids),
        options=len(option_rows),
        verified=verified,
        matched=sum(1 for q in questions if q.answer),
        archived_title=archived_title,
        archived_sessions=archived_sessions,
    )


def _verify(db: Session, exam_id: int, questions: list[ParsedQuestion], default_marks: float) -> int:
    """Read the stored paper back and compare every field of every question."""
    stored = db.execute(
        select(Question.id, Question.display_number, Question.text, Question.topic, Question.marks, Question.explanation)
        .where(Question.exam_id == exam_id)
        .order_by(Question.order_index)
    ).all()
    options: dict[int, dict[str, tuple[str, bool]]] = {}
    for qid, label, body, correct in db.execute(
        select(QuestionOption.question_id, QuestionOption.label, QuestionOption.text, QuestionOption.is_correct)
        .join(Question, Question.id == QuestionOption.question_id)
        .where(Question.exam_id == exam_id)
    ):
        options.setdefault(qid, {})[label] = (body, correct)
    if len(stored) != len(questions):
        raise VerificationError(f"{len(questions)} questions were sent but the database holds {len(stored)}.")
    for row, q in zip(stored, questions, strict=True):
        expected = (q.number, q.text, q.topic, q.marks or default_marks, q.explanation)
        want = {k: (v, k == q.answer) for k, v in q.options.items()}
        if tuple(row[1:]) != expected or options.get(row[0], {}) != want:
            raise VerificationError(f"question {q.number} was stored differently from the file.")
    return len(stored)
