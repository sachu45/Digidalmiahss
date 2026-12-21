"""Deterministic question/answer-key extraction from PDF, DOCX, TXT and
(preprocessed) image text.

This parser runs locally and costs nothing. Ollama is only used as an
optional assist layer on top of it (difficulty/topics), never as the
primary extractor for the testing build."""
import re
from dataclasses import dataclass, field


@dataclass
class ParsedQuestion:
    number: str
    text: str
    options: dict[str, str] = field(default_factory=dict)


# Universal option-label engine. Accepts Latin (a/A), digits (1-5, full support
# for Tamil medium papers using (1) (2)…) and Tamil letters (அ ஆ இ ஈ உ),
# with (x), x), x., [x] markers — normalised internally to a/b/c/d/e.
LABEL_ALIASES = {
    "a": "a", "b": "b", "c": "c", "d": "d", "e": "e",
    "1": "a", "2": "b", "3": "c", "4": "d", "5": "e",
    "அ": "a", "ஆ": "b", "இ": "c", "ஈ": "d", "உ": "e",
}
_LABEL_GROUP = "a|b|c|d|e|1|2|3|4|5|அ|ஆ|இ|ஈ|உ"
INLINE_LABEL_RE = re.compile(
    r"(?:^|(?<=\s))[\(\[]?\s*(" + _LABEL_GROUP + r")\s*[\)\].]\s*",
    re.UNICODE | re.IGNORECASE,
)
LINE_LABEL_RE = re.compile(
    r"^\s*[\(\[]?\s*(" + _LABEL_GROUP + r")\s*[\)\].]\s*",
    re.UNICODE | re.IGNORECASE,
)
QUESTION_START_RE = re.compile(r"^\s*(?:[Qq]\s*[.:\-]?\s*)?(\d{1,3})\s*[.)]\s+(.*)$")
NOISE_RE = re.compile(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f]")


def _clean(s: str) -> str:
    return NOISE_RE.sub("", s.replace("\u00a0", " ")).strip()


def _preamble_title(lines: list[str]) -> str:
    for ln in lines[:12]:
        t = _clean(ln)
        if 10 < len(t) < 160 and not QUESTION_START_RE.match(ln) and "____" not in t:
            return t
    return ""


def _split_options(body: str) -> tuple[str, dict[str, str]]:
    """Split a question body into (question_text, {label: text}).

    Handles all options on one line "(a) x (b) y …", options on separate
    lines, "(a)" and "a)" styles.
    """
    lines = [_clean(l) for l in body.split("\n")]
    combined = "\n".join(lines)
    matches = list(INLINE_LABEL_RE.finditer(combined))
    # also allow line-start labels like "a." that inline regex might miss
    line_offsets = []
    pos = 0
    for ln in lines:
        m = LINE_LABEL_RE.match(ln)
        if m:
            raw = (m.group(1) or "").lower()
            label = LABEL_ALIASES.get(raw)
            if label:
                line_offsets.append((pos, label, combined.find("\n", pos)))
        pos += len(ln) + 1

    marks: list[tuple[int, str]] = []
    for m in matches:
        raw = (m.group(1) or "").lower()
        label = LABEL_ALIASES.get(raw)
        if label:
            marks.append((m.start(), label))
    for offset, label, _ in line_offsets:
        marks.append((offset, label))
    marks = sorted(set(marks), key=lambda x: x[0])

    # de-duplicate consecutive same-label marks (keep first occurrence order)
    seen: dict[str, list[int]] = {}
    for idx, (offset, label) in enumerate(marks):
        seen.setdefault(label, []).append(offset)
    if not seen or sorted(seen.keys()) != list(seen.keys()):
        pass  # labels out of order still accepted in sequence below

    ordered = sorted(((off, lab) for lab, offs in seen.items() for off in offs), key=lambda x: x[0])
    final: list[tuple[int, str]] = []
    last_label = ""
    for off, lab in ordered:
        if lab != last_label or not final:
            if lab not in [l for _, l in final]:
                final.append((off, lab))
                last_label = lab
    if not final:
        return combined.strip(), {}

    question_text = _clean(combined[: final[0][0]])
    options: dict[str, str] = {}
    for i, (off, label) in enumerate(final):
        end = final[i + 1][0] if i + 1 < len(final) else len(combined)
        options[label] = _clean(combined[off:end])
    options = {k: _strip_label_prefix(k, v) for k, v in options.items() if v}
    return question_text, options


def _strip_label_prefix(label: str, text: str) -> str:
    return re.sub(
        r"^\s*[\(\[]?\s*(?:a|b|c|d|e|1|2|3|4|5|அ|ஆ|இ|ஈ|உ)\s*[\)\]\.]\s*",
        "",
        text,
        count=1,
        flags=re.UNICODE | re.IGNORECASE,
    )


def parse_mcq_text(text: str) -> tuple[list[ParsedQuestion], list[str]]:
    """Parse raw text into MCQs. Returns (questions, warnings)."""
    lines = [_clean(l) for l in text.split("\n")]
    warnings: list[str] = []
    questions: list[ParsedQuestion] = []
    seen_numbers: dict[str, int] = {}
    current: ParsedQuestion | None = None
    current_body: list[str] = []
    preamble: list[str] = []

    def flush():
        nonlocal current, current_body
        if current is None:
            return
        q_text, options = _split_options("\n".join(current_body))
        if not q_text and options:
            q_text = "(question text not detected — edit manually)"
        if q_text or options:
            current.text = q_text
            current.options = options
            questions.append(current)
        current = None
        current_body = []

    for raw in lines:
        line = raw.rstrip()
        if not line:
            continue
        m = QUESTION_START_RE.match(line)
        if m:
            flush()
            num = m.group(1)
            rest = m.group(2).strip()
            seen_numbers[num] = seen_numbers.get(num, 0) + 1
            number = num if seen_numbers[num] == 1 else f"{num}.{seen_numbers[num]}"
            current = ParsedQuestion(number=number, text="")
            current_body = [rest] if rest else []
        elif current is not None:
            current_body.append(line)
        elif not questions:
            preamble.append(line)
    flush()

    # warnings for poor-quality parses
    dups = sorted({n for n, c in seen_numbers.items() if c > 1}, key=lambda x: int(x) if x.isdigit() else 0)
    if dups:
        warnings.append("Duplicate question number(s) found and preserved: " + ", ".join(dups))
    incomplete = [q.number for q in questions if len(q.options) < 2]
    if incomplete:
        warnings.append(
            f"{len(incomplete)} question(s) have fewer than 2 detected options "
            f"(numbers {', '.join(incomplete[:20])}). Review them manually."
        )
    if preamble:
        warnings.append("Preamble/header lines were ignored: " + (_clean(preamble[0])[:80] + ("…" if len(preamble[0]) > 80 else "")))
    return questions, warnings


ANSWER_KEY_MARKER_RE = re.compile(r"answer\s*key|teacher\s*copy", re.IGNORECASE)


def split_paper_and_key(text: str) -> tuple[str, str]:
    """If the document itself contains an answer key section (e.g. a teacher
    copy 'ANSWER KEY' block at the end), split it off so key lines are never
    mistaken for questions. A heading must look like a section title, not a
    sentence such as 'The answer key is given on the last page'."""
    marker = ANSWER_KEY_MARKER_RE
    candidates = []
    for i, line in enumerate(text.split("\n")):
        if marker.search(line):
            stripped = line.strip().lower()
            heading_like = len(line.strip()) <= 90 and not stripped.endswith(".")
            candidates.append((i, heading_like))
    if not candidates:
        return text, ""
    # prefer the last heading-like occurrence; keys follow the questions
    for i, ok in reversed(candidates):
        if ok:
            lines = text.split("\n")
            return "\n".join(lines[:i]), "\n".join(lines[i:])
    lines = text.split("\n")
    i = candidates[-1][0]
    return "\n".join(lines[:i]), "\n".join(lines[i:])


def parse_answer_key_text(text: str) -> list[tuple[str, str]]:
    """Parse answer keys like: '1. (b)', '1. b', '1 - c', '1) A',
    '1 | (d) | 18 | (d)' tables, digits '1 2 3 4' or Tamil 'அ ஆ இ ஈ'.
    Returns [(question_number, label a-e)]."""
    text = _clean(text)
    entries: list[tuple[str, str]] = []
    pattern = re.compile(
        r"(\d{1,3})\s*[.):\-\t|]\s*[\(\[]?\s*(" + _LABEL_GROUP + r")\s*[\)\]]?\*?\s*(?=\s|$|,|;|\|)",
        re.IGNORECASE,
    )
    for m in pattern.finditer(text):
        raw = m.group(2).lower()
        entries.append((m.group(1), LABEL_ALIASES.get(raw, raw)))
    if len(entries) >= 3:
        return entries
    # fallback: strict "num letter" pairs separated by whitespace
    entries = []
    pattern2 = re.compile(r"(?<![\w.])(\d{1,3})\s+([a-dA-D])(?=[\s,;|$])")
    for m in pattern2.finditer(text):
        entries.append((m.group(1), m.group(2).lower()))
    return entries


def extract_text_from_docx(path: str) -> str:
    import docx

    doc = docx.Document(path)
    parts: list[str] = []
    for para in doc.paragraphs:
        parts.append(para.text)
    for table in doc.tables:
        for row in table.rows:
            parts.append(" | ".join(c.text for c in row.cells))
    return "\n".join(parts)


def extract_text_from_pdf(path: str) -> str:
    try:
        import pdfplumber

        out: list[str] = []
        with pdfplumber.open(path) as pdf:
            for page in pdf.pages:
                t = page.extract_text() or ""
                if t:
                    out.append(t)
        if out:
            return "\n".join(out)
    except Exception:
        pass
    from pypdf import PdfReader

    reader = PdfReader(path)
    return "\n".join((page.extract_text() or "") for page in reader.pages)
