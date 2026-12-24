from typing import Literal

from pydantic import BaseModel, Field, field_validator

VALID_COMBOS = (
    "11th-commerce-english",
    "11th-commerce-tamil",
    "12th-commerce-english",
    "12th-commerce-tamil",
    "11th-accountancy-english",
    "11th-accountancy-tamil",
    "12th-accountancy-english",
    "12th-accountancy-tamil",
)


class ChangeCredentialsIn(BaseModel):
    current_username: str = Field(min_length=1)
    current_password: str = Field(min_length=1)
    new_username: str = Field(min_length=3, max_length=60)
    new_password: str = Field(min_length=6, max_length=100)

    @field_validator("new_username", "new_password")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Value must not be empty")
        return v.strip()


class LoginIn(BaseModel):
    username: str = Field(min_length=1)
    password: str = Field(min_length=1)


class SessionCreateIn(BaseModel):
    student_name: str = Field(min_length=1, max_length=120)
    standard: str = Field(min_length=1, max_length=10)
    section: str = Field(min_length=1, max_length=10)
    exam_key: str = Field(min_length=1, max_length=60)

    @field_validator("student_name")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Name must not be empty")
        return v.strip()

    @field_validator("standard")
    @classmethod
    def valid_standard(cls, v: str) -> str:
        v = v.strip()
        if v not in {"11th", "12th"}:
            raise ValueError("Standard must be 11th or 12th")
        return v

    @field_validator("section")
    @classmethod
    def valid_section(cls, v: str) -> str:
        v = v.strip().upper()
        if not (1 <= len(v) <= 6) or not v.isalnum():
            raise ValueError("Enter a valid section (e.g. A, B, C)")
        return v

    @field_validator("exam_key")
    @classmethod
    def valid_key(cls, v: str) -> str:
        if v not in VALID_COMBOS:
            raise ValueError("Unknown class/subject + language selection")
        return v


class AnswerIn(BaseModel):
    question_id: int
    option_id: int | None = None
    marked: bool = False


class AnswersIn(BaseModel):
    """Answers collected while the phone was offline, sent in one request."""

    answers: list[AnswerIn] = Field(default_factory=list, max_length=1000)


class OptionIn(BaseModel):
    label: str = Field(min_length=1, max_length=2)
    text: str = Field(min_length=0)

    @field_validator("label")
    @classmethod
    def norm_label(cls, v: str) -> str:
        v = v.strip().lower().replace("(", "").replace(")", "")
        if v not in {"a", "b", "c", "d", "e"}:
            raise ValueError("Option label must be a, b, c, d or e")
        return v


class QuestionUpsertIn(BaseModel):
    text: str = Field(min_length=1)
    display_number: str | None = None
    topic: str = ""
    marks: float = 1.0
    explanation: str | None = None  # None = leave as it is
    options: list[OptionIn] = Field(min_length=2, max_length=6)
    correct_label: str = Field(min_length=1, max_length=2)


class ManualKeyIn(BaseModel):
    answer_label: str = Field(min_length=1, max_length=2)

    @field_validator("answer_label")
    @classmethod
    def norm(cls, v: str) -> str:
        v = v.strip().lower().replace("(", "").replace(")", "")
        if v not in {"a", "b", "c", "d", "e", "1", "2", "3", "4"}:
            raise ValueError("Answer must be a-e (or 1-4)")
        return v


class KeyEntryIn(BaseModel):
    question_number: str
    answer_label: str

    @field_validator("answer_label")
    @classmethod
    def norm(cls, v: str) -> str:
        v = v.strip().lower().replace("(", "").replace(")", "")
        v = ANSWER_LABEL_ALIASES.get(v, v)
        if v not in {"a", "b", "c", "d", "e"}:
            raise ValueError("Answer must be a-e (or 1-4 / Tamil)")
        return v


ANSWER_LABEL_ALIASES = {"1": "a", "2": "b", "3": "c", "4": "d", "அ": "a", "ஆ": "b", "இ": "c", "ஈ": "d"}


class AnswerKeyIn(BaseModel):
    entries: list[KeyEntryIn] = Field(min_length=1)


class DifficultyAutoIn(BaseModel):
    mode: str = "manual"


class ShuffleIn(BaseModel):
    mode: Literal["none", "questions", "options", "both"] = "both"


class ConfigUpdateIn(BaseModel):
    duration_default: int | None = Field(default=None, ge=1, le=600)
    marks_per_question: float | None = Field(default=None, ge=0.25, le=100)
    ai_budget_limit: float | None = Field(default=None, ge=0, le=1000)
    ai_enabled: bool | None = None
    ollama_base_url: str | None = Field(default=None, max_length=255)
    ollama_model: str | None = Field(default=None, max_length=120)
    ollama_api_key: str | None = Field(default=None, max_length=200)
    input_cost_per_1k: float | None = Field(default=None, ge=0, le=1000)
    output_cost_per_1k: float | None = Field(default=None, ge=0, le=1000)
    infra_cost_per_1k: float | None = Field(default=None, ge=0, le=1000)


class ExamMetaIn(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    subject: str | None = Field(default=None, max_length=255)
    duration_minutes: int | None = Field(default=None, ge=1, le=600)
    class_subject: str | None = Field(default=None, max_length=30)
    language: str | None = Field(default=None, max_length=10)
    shuffle_mode: Literal["none", "questions", "options", "both"] | None = None


# ---------- Response models ----------


class OptionOut(BaseModel):
    id: int
    label: str
    text: str


class StudentQuestionOut(BaseModel):
    id: int
    display_number: str
    text: str
    topic: str
    marks: float
    options: list[OptionOut]


class SessionOut(BaseModel):
    token: str
    student_name: str
    class_subject: str
    language: str
    status: str
    started_at: object | None = None
    expires_at: object | None = None
    submitted_at: object | None = None
    auto_submitted: bool = False
    answered_count: int = 0
    total_questions: int = 0
    remaining_seconds: int | None = None
    duration_minutes: int = 0
    exam_title: str = ""
    exam_subject: str = ""


class ReportSummaryOut(BaseModel):
    session_token: str
    student_name: str
    exam_title: str
    class_subject: str
    language: str
    submitted_at: object | None = None
    total_questions: int
    correct: int
    incorrect: int
    unanswered: int
    total_marks: float
    marks_obtained: float
    percentage: float
    accuracy: float
    duration_seconds: int
    performance_level: str


class QuestionAnalysisOut(BaseModel):
    question_id: int
    display_number: str
    question: str
    topic: str
    marks: float
    student_label: str | None
    student_text: str | None
    correct_label: str | None
    correct_text: str | None
    result: object


class ReportFullOut(ReportSummaryOut):
    exam_id: int
    exam_date: object
    key_missing: int = 0
    strong_topics: list = []
    weak_topics: list = []
    question_analysis: list[QuestionAnalysisOut] = []
