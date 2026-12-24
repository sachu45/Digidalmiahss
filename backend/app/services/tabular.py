"""Question import from spreadsheets (.xlsx) and .csv files.

One row per question. Columns are found by their header, in any order:
  No | Question | Option A | Option B | Option C | Option D | (Option E)
     | Answer | Explanation | Topic | Marks"""
import csv
import io
import re

from .extract import ParsedQuestion, _answer_value, _clean, decode_text

_HEADERS = {
    "number": {"no", "sno", "slno", "qno", "number", "questionno", "questionnumber", "sl", "எண்", "வஎண்", "வினாஎண்"},
    "text": {"question", "questions", "questiontext", "வினா", "கேள்வி"},
    "answer": {"answer", "correct", "correctanswer", "correctoption", "key", "answerkey", "ans", "விடை", "சரியானவிடை"},
    "explanation": {"explanation", "solution", "விளக்கம்"},
    "topic": {"topic", "chapter", "unit", "lesson", "பாடம்", "அலகு"},
    "marks": {"mark", "marks", "மதிப்பெண்"},
    "a": {"a", "optiona", "option1", "opta", "choicea", "அ", "விருப்பம்அ"},
    "b": {"b", "optionb", "option2", "optb", "choiceb", "ஆ", "விருப்பம்ஆ"},
    "c": {"c", "optionc", "option3", "optc", "choicec", "இ", "விருப்பம்இ"},
    "d": {"d", "optiond", "option4", "optd", "choiced", "ஈ", "விருப்பம்ஈ"},
    "e": {"e", "optione", "option5", "opte", "choicee", "உ", "விருப்பம்உ"},
}

HEADER_HELP = (
    "The first row must contain column headings: Question, Option A, Option B, Option C, Option D, Answer "
    "(optional: No, Explanation, Topic, Marks)."
)


class ImportFormatError(ValueError):
    """The file was readable but does not contain questions we can import."""


def _norm(cell: str) -> str:
    return re.sub(r"[\s_.\-:()/#]", "", cell).lower()


def _header_map(row: list[str]) -> dict[str, int] | None:
    found: dict[str, int] = {}
    for i, cell in enumerate(row):
        key = _norm(cell)
        for name, aliases in _HEADERS.items():
            if key in aliases and name not in found:
                found[name] = i
    return found if {"text", "a", "b"} <= found.keys() else None


def _cell(cell) -> str:
    """Show a cell the way the teacher sees it (5 not 5.0, 18% not 0.18)."""
    v = cell.value
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float)):
        if "%" in (cell.number_format or ""):
            return f"{round(v * 100, 6):g}%"
        return str(int(v)) if float(v).is_integer() else repr(v)
    if hasattr(v, "strftime"):
        return v.strftime("%d-%m-%Y")
    return str(v)


def _row_answer(raw: str, options: dict[str, str]) -> tuple[str | None, str]:
    """Label for an Answer cell, which may hold 'B', '2' or the option's text."""
    label = _answer_value(raw, options) if raw else None
    same = next((k for k, v in options.items() if raw and v.casefold() == raw.casefold()), None)
    if same and same != label:
        if len(raw) > 1:
            return same, raw
        # "1" could be the first option or the option whose value is 1
        return None, f"{raw} (option number or option value?)"
    return label, raw


def _sheets(path: str, suffix: str) -> list[tuple[str, list[list[str]]]]:
    if suffix == ".csv":
        with open(path, "rb") as f:
            text = decode_text(f.read())
        first = next((ln for ln in text.splitlines() if ln.strip()), "")
        delimiter = max(",;\t|", key=first.count)
        return [("CSV", [list(r) for r in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)])]
    import openpyxl

    wb = openpyxl.load_workbook(path, data_only=True)
    return [(ws.title, [[_cell(c) for c in row] for row in ws.iter_rows()]) for ws in wb.worksheets]


def parse_question_table(path: str, suffix: str) -> tuple[list[ParsedQuestion], list[str], str]:
    """Returns (questions, warnings, title)."""
    questions: list[ParsedQuestion] = []
    warnings: list[str] = []
    title = ""
    seen: dict[str, int] = {}
    for name, rows in _sheets(path, suffix):
        rows = [[_clean(c) for c in r] for r in rows]
        head = next(((i, m) for i, r in enumerate(rows[:15]) if (m := _header_map(r))), None)
        if head is None:
            if any(any(r) for r in rows):
                warnings.append(f"Sheet '{name}' was ignored — no question headings found. {HEADER_HELP}")
            continue
        at, cols = head
        title = title or next((c for r in rows[:at] for c in r if 10 < len(c) < 160), "")
        known = set(cols.values())
        extra = [c for i, c in enumerate(rows[at]) if c and i not in known]
        if extra:
            warnings.append("Column(s) not used by the examination and ignored: " + ", ".join(extra))
        get = lambda r, k: r[cols[k]] if k in cols and cols[k] < len(r) else ""  # noqa: E731
        for r in rows[at + 1 :]:
            if not any(get(r, k) for k in ("text", "a", "b", "c", "d", "e")):
                continue  # blank row
            number = re.sub(r"\.0$|[.)]$", "", get(r, "number")) or str(len(questions) + 1)
            seen[number] = seen.get(number, 0) + 1
            if seen[number] > 1:
                number = f"{number}.{seen[number]}"
            options = {k: get(r, k) for k in "abcde" if get(r, k)}
            answer, raw = _row_answer(get(r, "answer"), options)
            try:
                marks = float(get(r, "marks")) or None
            except ValueError:
                marks = None
            questions.append(
                ParsedQuestion(
                    number=number[:20],
                    text=get(r, "text"),
                    options=options,
                    answer=answer,
                    answer_raw=raw,
                    explanation=get(r, "explanation"),
                    topic=get(r, "topic")[:160],
                    marks=marks,
                )
            )
    if not questions:
        raise ImportFormatError("No questions found in the spreadsheet. " + HEADER_HELP)
    return questions, warnings, title
