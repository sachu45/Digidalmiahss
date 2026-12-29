from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    """Naive UTC — SQLite round-trips datetimes without tzinfo, so keep the
    whole app on naive UTC internally (converted to UTC-labeled ISO at the API)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def iso_z(dt: datetime | None) -> str | None:
    """Serialize a stored naive-UTC datetime as UTC-labeled ISO string."""
    if dt is None:
        return None
    return dt.isoformat() + "Z"


class Exam(Base):
    __tablename__ = "exams"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(255), default="Untitled Examination")
    subject: Mapped[str] = mapped_column(String(255), default="")
    class_subject: Mapped[str] = mapped_column(String(30), default="")  # 11th-commerce etc
    language: Mapped[str] = mapped_column(String(10), default="english")  # english | tamil
    duration_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    shuffle_mode: Mapped[str] = mapped_column(String(10), default="none")  # none|questions|options|both
    status: Mapped[str] = mapped_column(String(20), default="draft")  # draft | published | archived
    # goes up whenever a question changes: names the copy phones and the CDN keep
    content_version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    paper_filename: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    questions: Mapped[list["Question"]] = relationship(
        back_populates="exam", cascade="all, delete-orphan", order_by="Question.order_index"
    )
    answer_keys: Mapped[list["AnswerKeyEntry"]] = relationship(
        back_populates="exam", cascade="all, delete-orphan"
    )

    @property
    def subject_code(self) -> str:
        """ACC / COM, from the category stored on the paper. The student
        interface picks its visual theme from this and nothing else."""
        return "ACC" if "accountancy" in (self.class_subject or "") else "COM"


class Question(Base):
    __tablename__ = "questions"

    id: Mapped[int] = mapped_column(primary_key=True)
    exam_id: Mapped[int] = mapped_column(ForeignKey("exams.id"), index=True)
    display_number: Mapped[str] = mapped_column(String(20), default="")
    order_index: Mapped[int] = mapped_column(Integer, default=0)
    text: Mapped[str] = mapped_column(Text)
    topic: Mapped[str] = mapped_column(String(160), default="")
    marks: Mapped[float] = mapped_column(Float, default=1.0)
    explanation: Mapped[str] = mapped_column(Text, default="", server_default="")
    source: Mapped[str] = mapped_column(String(20), default="upload")  # upload | manual
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    exam: Mapped["Exam"] = relationship(back_populates="questions")
    options: Mapped[list["QuestionOption"]] = relationship(
        back_populates="question", cascade="all, delete-orphan", order_by="QuestionOption.label"
    )


class QuestionOption(Base):
    __tablename__ = "question_options"
    __table_args__ = (UniqueConstraint("question_id", "label", name="uq_question_label"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    question_id: Mapped[int] = mapped_column(ForeignKey("questions.id"), index=True)
    label: Mapped[str] = mapped_column(String(2))  # a / b / c / d
    text: Mapped[str] = mapped_column(Text)
    is_correct: Mapped[bool] = mapped_column(Boolean, default=False)

    question: Mapped["Question"] = relationship(back_populates="options")


class AnswerKeyEntry(Base):
    __tablename__ = "answer_key_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    exam_id: Mapped[int] = mapped_column(ForeignKey("exams.id"), index=True)
    question_number: Mapped[str] = mapped_column(String(20))
    answer_label: Mapped[str] = mapped_column(String(2))
    source: Mapped[str] = mapped_column(String(20), default="upload")  # upload | manual
    matched_question_id: Mapped[int | None] = mapped_column(
        ForeignKey("questions.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    exam: Mapped["Exam"] = relationship(back_populates="answer_keys")


class ExamSession(Base):
    __tablename__ = "exam_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    token: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    student_name: Mapped[str] = mapped_column(String(120))
    standard: Mapped[str] = mapped_column(String(10), default="")
    section: Mapped[str] = mapped_column(String(10), default="")
    exam_id: Mapped[int] = mapped_column(ForeignKey("exams.id"), index=True)
    class_subject: Mapped[str] = mapped_column(String(30), default="")
    language: Mapped[str] = mapped_column(String(10), default="english")
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    question_order: Mapped[list | None] = mapped_column(JSON, nullable=True)  # per-session shuffled ids
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="active")  # active | submitted
    auto_submitted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    exam: Mapped["Exam"] = relationship()
    answers: Mapped[list["StudentAnswer"]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )


class StudentAnswer(Base):
    __tablename__ = "student_answers"
    __table_args__ = (UniqueConstraint("session_id", "question_id", name="uq_session_question"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("exam_sessions.id"), index=True)
    question_id: Mapped[int] = mapped_column(ForeignKey("questions.id"), index=True)
    option_id: Mapped[int | None] = mapped_column(ForeignKey("question_options.id"), nullable=True)
    marked: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    session: Mapped["ExamSession"] = relationship(back_populates="answers")
    option: Mapped["QuestionOption"] = relationship()


class StudentReport(Base):
    __tablename__ = "student_reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("exam_sessions.id"), unique=True, index=True
    )
    student_name: Mapped[str] = mapped_column(String(120))
    standard: Mapped[str] = mapped_column(String(10), default="")
    section: Mapped[str] = mapped_column(String(10), default="")
    class_subject: Mapped[str] = mapped_column(String(30), default="")
    language: Mapped[str] = mapped_column(String(10), default="english")
    total_questions: Mapped[int] = mapped_column(Integer, default=0)
    correct: Mapped[int] = mapped_column(Integer, default=0)
    incorrect: Mapped[int] = mapped_column(Integer, default=0)
    unanswered: Mapped[int] = mapped_column(Integer, default=0)
    key_missing: Mapped[int] = mapped_column(Integer, default=0)
    total_marks: Mapped[float] = mapped_column(Float, default=0.0)
    marks_obtained: Mapped[float] = mapped_column(Float, default=0.0)
    percentage: Mapped[float] = mapped_column(Float, default=0.0)
    accuracy: Mapped[float] = mapped_column(Float, default=0.0)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=0)
    performance_level: Mapped[str] = mapped_column(String(40), default="")
    strong_topics: Mapped[list | None] = mapped_column(JSON, default=list)
    weak_topics: Mapped[list | None] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    session: Mapped["ExamSession"] = relationship()


class StudentReportBackup(Base):
    """Copy of student reports taken off the live table once a paper reaches
    the retention limit (see app/services/retention.py). Stays in the same
    database. Nothing in the app reads this table yet."""

    __tablename__ = "student_reports_backup"

    id: Mapped[int] = mapped_column(primary_key=True)
    original_id: Mapped[int] = mapped_column(Integer, index=True)
    exam_id: Mapped[int] = mapped_column(Integer, index=True)
    session_id: Mapped[int] = mapped_column(Integer, index=True)
    student_name: Mapped[str] = mapped_column(String(120))
    standard: Mapped[str] = mapped_column(String(10), default="")
    section: Mapped[str] = mapped_column(String(10), default="")
    class_subject: Mapped[str] = mapped_column(String(30), default="")
    language: Mapped[str] = mapped_column(String(10), default="english")
    total_questions: Mapped[int] = mapped_column(Integer, default=0)
    correct: Mapped[int] = mapped_column(Integer, default=0)
    incorrect: Mapped[int] = mapped_column(Integer, default=0)
    unanswered: Mapped[int] = mapped_column(Integer, default=0)
    key_missing: Mapped[int] = mapped_column(Integer, default=0)
    total_marks: Mapped[float] = mapped_column(Float, default=0.0)
    marks_obtained: Mapped[float] = mapped_column(Float, default=0.0)
    percentage: Mapped[float] = mapped_column(Float, default=0.0)
    accuracy: Mapped[float] = mapped_column(Float, default=0.0)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=0)
    performance_level: Mapped[str] = mapped_column(String(40), default="")
    strong_topics: Mapped[list | None] = mapped_column(JSON, default=list)
    weak_topics: Mapped[list | None] = mapped_column(JSON, default=list)
    report_created_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    backed_up_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AIUsageLog(Base):
    __tablename__ = "ai_usage_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    purpose: Mapped[str] = mapped_column(String(50))
    provider: Mapped[str] = mapped_column(String(30), default="ollama")
    model: Mapped[str] = mapped_column(String(120), default="")
    base_url: Mapped[str] = mapped_column(String(255), default="")
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0)
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0)
    total_tokens: Mapped[int] = mapped_column(Integer, default=0)
    estimated_cost: Mapped[float] = mapped_column(Float, default=0.0)
    status: Mapped[str] = mapped_column(String(20), default="ok")  # ok | error | blocked
    detail: Mapped[str] = mapped_column(Text, default="")


class Setting(Base):
    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default="")
