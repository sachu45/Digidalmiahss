"""Deterministic question/answer-key extraction from PDF, DOCX, TXT and
(preprocessed) image text.

This parser runs locally and costs nothing. Ollama is only used as an
optional assist layer on top of it, never as the primary extractor.

Design rule: nothing is ever dropped silently. Whatever cannot be understood
stays attached to the question it was found in and is reported by
`paper_import.validate_questions`."""
import re
from dataclasses import dataclass, field

# Stands in for a picture that cannot be imported, so it can be reported
# against the exact question that contained it.
IMAGE_MARK = "\ufffc"
MISSING_TEXT = "(question text not detected — edit manually)"


@dataclass
class ParsedQuestion:
    number: str
    text: str
    options: dict[str, str] = field(default_factory=dict)
    answer: str | None = None  # normalised label a-e, when the file states one
    answer_raw: str = ""  # what the file literally said (kept for error reports)
    explanation: str = ""
    topic: str = ""
    marks: float | None = None
    has_image: bool = False


# Universal option-label engine. Accepts Latin (a/A), digits (1-5, as used by
# Tamil medium papers) and Tamil letters (அ ஆ இ ஈ உ), written as (x), [x], x)
# or x. — normalised internally to a/b/c/d/e.
LABEL_ALIASES = {
    "a": "a", "b": "b", "c": "c", "d": "d", "e": "e",
    "1": "a", "2": "b", "3": "c", "4": "d", "5": "e",
    "அ": "a", "ஆ": "b", "இ": "c", "ஈ": "d", "உ": "e",
}
_LABEL_GROUP = "a|b|c|d|e|1|2|3|4|5|அ|ஆ|இ|ஈ|உ"
_RANK = {"a": 0, "b": 1, "c": 2, "d": 3, "e": 4}

_PAREN_RE = re.compile(r"(?<!\w)[(\[]\s*(" + _LABEL_GROUP + r")\s*[)\]]", re.IGNORECASE)
_CLOSE_RE = re.compile(r"(?<!\S)(" + _LABEL_GROUP + r")\s?[)\]]", re.IGNORECASE)
# "5.5 months" must never be read as option "5." — hence the (?!\d)
_DOT_RE = re.compile(r"(?<!\S)(" + _LABEL_GROUP + r")\s?\.(?!\d|g\.|e\.)", re.IGNORECASE)

NUMBERED_RE = re.compile(
    r"^\s*(?P<q>(?:Q(?:uestion|n|ue)?|வினா|கேள்வி)\s*(?:No\.?|எண்)?\s*[.:\-]?\s*)?"
    r"(?P<n>\d{1,3})\s*(?P<d>[.)\]](?!\d)|(?<=\d)[:\-](?!\d))?\s*(?P<rest>.*)$",
    re.IGNORECASE,
)
NOISE_RE = re.compile(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\ufeff]")

_ANSWER_WORD = r"(?:correct\s+)?(?:ans(?:wer)?|key)|(?:சரியான\s+)?விடை"
_ANSWER_LINE_RE = re.compile(rf"^\s*[(\[]?\s*(?:{_ANSWER_WORD})\s*(?:is\s*)?[:.\-–=]+\s*(?P<v>.*)$", re.IGNORECASE)
_ANSWER_TAIL_RE = re.compile(
    rf"\s+[(\[]?\s*(?:ans(?:wer)?|விடை)\s*[:.\-–=]+\s*[(\[]?\s*(?P<v>{_LABEL_GROUP})\s*[)\]]?\s*[)\]]?\s*$",
    re.IGNORECASE,
)
_EXPLANATION_RE = re.compile(r"^\s*(?:explanation|solution|விளக்கம்)\s*[:.\-–]+\s*(?P<v>.*)$", re.IGNORECASE)


def _clean(s: str) -> str:
    return NOISE_RE.sub("", s.replace("\u00a0", " ")).strip()


def normalise_label(raw: str) -> str | None:
    """'(B)', 'b.', '2', 'ஆ' -> 'b'. None when it is not an option label."""
    v = re.sub(r"[()\[\].:\s*]", "", str(raw or "")).lower()
    v = re.sub(r"^option", "", v)
    return LABEL_ALIASES.get(v)


# ------------------------------------------------------------------ options


@dataclass
class _Mark:
    start: int
    end: int
    rank: int
    style: str
    strong: bool  # starts a line or a visual column


def _option_marks(body: str) -> list[_Mark]:
    marks: list[_Mark] = []
    for kind, rx in (("paren", _PAREN_RE), ("close", _CLOSE_RE), ("dot", _DOT_RE)):
        for m in rx.finditer(body):
            raw = m.group(1)
            before = body[: m.start()]
            strong = not before.strip(" ") or before.endswith(("\n", "\t", "  ", "| "))
            if raw.isdigit():
                script = "digit"
                if kind != "paren" and not strong:
                    continue  # "in 2. the" inside a sentence is not a label
            elif raw.isascii():
                script = "upper" if raw.isupper() else "lower"
            else:
                script = "tamil"
            marks.append(_Mark(m.start(), m.end(), _RANK[LABEL_ALIASES[raw.lower()]], f"{kind}-{script}", strong))
    marks.sort(key=lambda k: k.start)
    return marks


def _best_chain(marks: list[_Mark]) -> tuple[int, list[_Mark]]:
    """Best run of labels in increasing order. Rewards complete a-b-c-d runs
    whose labels start a line/column; ties go to the run that starts last,
    because statements such as '(a) … (b) …' come before the real options."""
    best: list[tuple[int, int, list[_Mark]]] = []
    for i, m in enumerate(marks):
        own = 10 + (3 if m.strong else 0)
        cand = (own - 4 * m.rank, m.start, [m])
        for j in range(i):
            score, start, chain = best[j]
            prev = chain[-1]
            if prev.rank >= m.rank or prev.end > m.start:
                continue
            c = (score + own - 4 * (m.rank - prev.rank - 1), start, chain + [m])
            if c[:2] > cand[:2]:
                cand = c
        best.append(cand)
    if not best:
        return 0, []
    top = max(best, key=lambda b: (b[0], b[1]))
    return top[0], top[2]


def _find_options(body: str) -> list[_Mark]:
    marks = _option_marks(body)
    chain: list[_Mark] = []
    top = (0, -1)
    for style in {m.style for m in marks}:
        score, c = _best_chain([m for m in marks if m.style == style])
        if c and (score, c[0].start) > top:
            top, chain = (score, c[0].start), c
    if len(chain) < 4:  # sloppy papers mix "(A)", "b)" and "c." in one question
        _, mixed = _best_chain(marks)
        if len(chain) < len(mixed) <= 4:
            chain = mixed
    if len(chain) == 1 and not (chain[0].strong and chain[0].rank == 0):
        return []
    return chain


def _split_options(body: str) -> tuple[str, dict[str, str]]:
    """Split a question body into (question_text, {label: text})."""
    body = "\n".join(_clean(line) for line in body.split("\n"))
    chain = _find_options(body)
    if not chain:
        return body.strip(), {}
    options: dict[str, str] = {}
    for i, m in enumerate(chain):
        end = chain[i + 1].start if i + 1 < len(chain) else len(body)
        options["abcde"[m.rank]] = _clean(body[m.end : end]).strip("|").strip()
    return _clean(body[: chain[0].start]).rstrip("|").strip(), options


# ---------------------------------------------------------------- questions


def _answer_value(value: str, options: dict[str, str]) -> str | None:
    value = _clean(value)
    m = re.match(r"^[(\[]?\s*(" + _LABEL_GROUP + r")\s*(?:[)\].:]|\s|$)", value, re.IGNORECASE)
    if m:
        return LABEL_ALIASES[m.group(1).lower()]
    wanted = value.rstrip(".").casefold()
    return next((k for k, v in options.items() if wanted and v.rstrip(".").casefold() == wanted), None)


def build_question(number: str, body_lines: list[str]) -> ParsedQuestion | None:
    """Turn the raw lines of one question into a ParsedQuestion."""
    kept: list[str] = []
    explanation: list[str] = []
    answer_raw = ""
    in_explanation = False
    options_seen = False
    for line in body_lines:
        m = _ANSWER_LINE_RE.match(line)
        if m and m.group("v").strip():
            answer_raw, in_explanation = m.group("v").strip(), False
            options_seen = True
            continue
        m = _EXPLANATION_RE.match(line)
        if m and options_seen:
            in_explanation = True
            explanation.append(m.group("v").strip())
            continue
        if in_explanation:
            explanation.append(line.strip())
            continue
        m = _ANSWER_TAIL_RE.search(line)
        if m:
            answer_raw = m.group("v")
            line = line[: m.start()]
        options_seen = options_seen or bool(_option_marks(line))
        kept.append(line)

    text, options = _split_options("\n".join(kept))
    if not (text or options or answer_raw or explanation):
        return None
    has_image = any(IMAGE_MARK in s for s in [text, *options.values()])
    strip_img = lambda s: s.replace(IMAGE_MARK, "").strip()  # noqa: E731
    options = {k: strip_img(v) for k, v in options.items()}
    return ParsedQuestion(
        number=number,
        text=strip_img(text) or MISSING_TEXT,
        options=options,
        answer=_answer_value(answer_raw, options) if answer_raw else None,
        answer_raw=answer_raw,
        explanation=strip_img("\n".join(explanation)),
        has_image=has_image,
    )


@dataclass
class _Head:
    line: int
    n: int
    delim: str
    prefixed: bool
    rest: str


def _heads(lines: list[str]) -> list[_Head]:
    """Every line that *could* start a question."""
    out = []
    for i, line in enumerate(lines):
        m = NUMBERED_RE.match(line)
        if not m:
            continue
        prefixed, delim = bool(m.group("q")), m.group("d") or ""
        if not prefixed and delim not in {".", ")", "]"}:
            continue
        out.append(_Head(i, int(m.group("n")), "Q" if prefixed else delim, prefixed, m.group("rest").strip()))
    return out


def _numbered_block_end(heads: list[_Head], h: int, current: int) -> int | None:
    """Heads h.. may be the options/statements '1. 2. 3. 4.' of question
    `current` rather than new questions. True when they count 1..k and are
    followed by question current+1 (or the end). Returns the index of the first
    head after the block."""
    flat: list[tuple[int, int]] = []  # (head index, number)
    for idx in range(h, min(h + 7, len(heads))):
        head = heads[idx]
        flat.append((idx, head.n))
        if head.n <= 5 and head.delim in ".)]":
            for m in re.finditer(r"\s([1-5])\s?" + re.escape(head.delim) + r"(?!\d)", head.rest):
                flat.append((idx, int(m.group(1))))
    for k in (5, 4, 3, 2):
        if [n for _, n in flat[:k]] != list(range(1, k + 1)):
            continue
        after = flat[k] if len(flat) > k else None
        if after is None or (after[1] == current + 1 and after[0] != flat[k - 1][0]):
            return after[0] if after else len(heads)
    return None


def _segment(lines: list[str]) -> tuple[list[tuple[int, list[str]]], list[str]]:
    """Cut the paper into [(number, body lines)] plus the preamble."""
    heads = _heads(lines)
    if not heads:
        return [], [ln for ln in lines if ln.strip()]
    main_delim = heads[0].delim
    starts: list[_Head] = []
    skip_until = 0  # head index
    for h, head in enumerate(heads):
        if h < skip_until:
            continue
        if not starts:
            starts.append(head)
            continue
        last = starts[-1].n
        upcoming = heads[h + 1].n if h + 1 < len(heads) else None
        body = [starts[-1].rest, *lines[starts[-1].line + 1 : head.line]]
        if head.n == 1:
            if not _find_options("\n".join(body)):
                end = _numbered_block_end(heads, h, last)
                if end is not None:
                    skip_until = end
                    continue
            starts.append(head)
        elif head.n == last + 1 or head.prefixed:
            starts.append(head)
        elif head.delim != main_delim:
            continue  # e.g. a wrapped formula line "100) = 150"
        elif _find_options("\n".join(body)) or upcoming == head.n + 1:
            starts.append(head)  # gap, duplicate or out-of-order number
    segments = []
    for i, head in enumerate(starts):
        end = starts[i + 1].line if i + 1 < len(starts) else len(lines)
        segments.append((head.n, [head.rest, *lines[head.line + 1 : end]]))
    return segments, [ln for ln in lines[: starts[0].line] if ln.strip()]


def parse_mcq_text(text: str) -> tuple[list[ParsedQuestion], list[str]]:
    """Parse raw text into MCQs. Returns (questions, warnings)."""
    lines = [NOISE_RE.sub("", ln.replace("\u00a0", " ")).rstrip() for ln in text.split("\n")]
    segments, preamble = _segment(lines)
    warnings: list[str] = []
    questions: list[ParsedQuestion] = []
    seen: dict[int, int] = {}
    for n, body in segments:
        q = build_question(str(n), [ln for ln in body if ln.strip()])
        if q is None:
            q = ParsedQuestion(number=str(n), text=MISSING_TEXT)  # a bare "57." — keep and report
        seen[n] = seen.get(n, 0) + 1
        if seen[n] > 1:
            q.number = f"{n}.{seen[n]}"
        questions.append(q)

    dups = [str(n) for n, c in sorted(seen.items()) if c > 1]
    if dups:
        warnings.append("Duplicate question number(s) found and preserved: " + ", ".join(dups))
    incomplete = [q.number for q in questions if len(q.options) < 2]
    if incomplete:
        warnings.append(
            f"{len(incomplete)} question(s) have fewer than 2 detected options "
            f"(numbers {', '.join(incomplete[:20])}). Review them manually."
        )
    if preamble and questions:
        first = _clean(preamble[0])
        warnings.append("Preamble/header lines were ignored: " + first[:80] + ("…" if len(first) > 80 else ""))
    return questions, warnings


# --------------------------------------------------------------- answer key

_KEY_WORDS = r"answer\s*keys?|teacher'?s?\s*copy|விடைக்\s*குறிப்பு(?:கள்)?|விடைகள்|விடை\s*பட்டியல்"
ANSWER_KEY_MARKER_RE = re.compile(rf"{_KEY_WORDS}|^\W*answers?\W*$", re.IGNORECASE)
_KEY_HEADING_ONLY_RE = re.compile(rf"^\W*(?:(?:{_KEY_WORDS}|answers?)\W*)+$", re.IGNORECASE)
_KEY_PAIR_RE = re.compile(
    r"(?<![\w.])(\d{1,3})\s*[.):\-–\t|]\s*[(\[]?\s*(" + _LABEL_GROUP + r")\s*[)\]]?\*?(?=\s|$|[,;|])",
    re.IGNORECASE,
)


def _is_key_line(line: str) -> bool:
    if not _KEY_PAIR_RE.search(line):
        return False
    return not re.sub(r"[\s,;|]", "", _KEY_PAIR_RE.sub(" ", line))


def split_paper_and_key(text: str) -> tuple[str, str]:
    """Split a trailing answer-key section off the paper so key lines are never
    mistaken for questions — and, just as important, so that a question which
    merely *mentions* an answer key never cuts off the rest of the paper."""
    lines = text.split("\n")
    has_options = lambda chunk: bool(_find_options("\n".join(chunk)))  # noqa: E731

    for i in range(len(lines) - 1, -1, -1):
        line = lines[i].strip()
        if not line or len(line) > 90 or not ANSWER_KEY_MARKER_RE.search(line):
            continue
        only_heading = bool(_KEY_HEADING_ONLY_RE.match(line))
        head_like = NUMBERED_RE.match(line)
        if not only_heading and (line.endswith((".", "?")) or _option_marks(line) or (head_like and head_like.group("d"))):
            continue
        if not has_options(lines[:i]):
            continue  # a title such as "TEACHER COPY WITH ANSWER KEY"
        tail = "\n".join(lines[i + 1 :])
        solid = re.sub(r"\s", "", tail)
        covered = sum(len(re.sub(r"\s", "", m.group(0))) for m in _KEY_PAIR_RE.finditer(tail))
        if (only_heading and (covered or len(solid) < 40)) or (solid and covered / len(solid) >= 0.35):
            return "\n".join(lines[:i]), "\n".join(lines[i:])

    # No usable heading: accept a trailing block made only of "12. (b)" pairs.
    i = len(lines)
    pairs = 0
    while i > 0 and (not lines[i - 1].strip() or _is_key_line(lines[i - 1])):
        i -= 1
        pairs += len(_KEY_PAIR_RE.findall(lines[i]))
    if pairs >= 3 and has_options(lines[:i]):
        return "\n".join(lines[:i]), "\n".join(lines[i:])
    return text, ""


def parse_answer_key_text(text: str) -> list[tuple[str, str]]:
    """Parse answer keys like: '1. (b)', '1. b', '1 - c', '1) A',
    '1 | (d) | 18 | (d)' tables, digits '1 2 3 4' or Tamil 'அ ஆ இ ஈ'.
    Returns [(question_number, label a-e)]."""
    text = _clean(text)
    entries = [(m.group(1), LABEL_ALIASES[m.group(2).lower()]) for m in _KEY_PAIR_RE.finditer(text)]
    if len(entries) >= 3:
        return entries
    # fallback: strict "num letter" pairs separated by whitespace
    loose = [
        (m.group(1), m.group(2).lower())
        for m in re.finditer(r"(?<![\w.])(\d{1,3})\s+([a-eA-E])(?=[\s,;|]|$)", text)
    ]
    return loose if len(loose) > len(entries) else entries


def invalid_key_entries(text: str) -> list[tuple[str, str]]:
    """Key entries whose answer is not a usable label, e.g. '14. (f)'."""
    out = []
    rx = re.compile(r"(?<![\w.])(\d{1,3})\s*[.):\-–|]\s*[(\[]\s*([^\s()\[\]]{1,3})\s*[)\]]")
    for m in rx.finditer(text):
        if normalise_label(m.group(2)) is None:
            out.append((m.group(1), m.group(2)))
    return out


# -------------------------------------------------------------------- files

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
_MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
_SUP = str.maketrans("0123456789+-=()ni", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ")
_SUB = str.maketrans("0123456789+-=()", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎")


def _raise_text(t: str, up: bool) -> str:
    """x² must not become x2: keep super/subscripts as Unicode or ^/_ text."""
    s = t.strip()
    if not s or (up and s.lower() in {"st", "nd", "rd", "th"}):
        return t
    table = _SUP if up else _SUB
    if all(ord(ch) in table for ch in s):
        return t.translate(table)
    return ("^" if up else "_") + (s if len(s) == 1 else f"({s})")


def _group(s: str) -> str:
    return s if len(s) <= 1 or re.fullmatch(r"[\w.]+", s) else f"({s})"


def _math_text(el) -> str:
    kids = lambda e: "".join(_math_text(c) for c in e)  # noqa: E731
    part = lambda name: kids(el.find(_M + name)) if el.find(_M + name) is not None else ""  # noqa: E731
    tag = el.tag
    if tag == _M + "t":
        return el.text or ""
    if tag == _M + "f":
        return f"{_group(part('num'))}/{_group(part('den'))}"
    if tag == _M + "sSup":
        return part("e") + _raise_text(part("sup"), True)
    if tag == _M + "sSub":
        return part("e") + _raise_text(part("sub"), False)
    if tag == _M + "rad":
        deg = part("deg")
        return (_raise_text(deg, True) if deg else "") + "√" + _group(part("e"))
    if tag == _M + "d":
        return "(" + "".join(kids(e) for e in el.findall(_M + "e")) + ")"
    return kids(el)


def _run_text(el, vert: str = "") -> str:
    tag = el.tag
    if tag == _W + "t":
        t = el.text or ""
        return _raise_text(t, vert == "superscript") if vert in {"superscript", "subscript"} else t
    if tag in {_M + "oMath", _M + "oMathPara"}:
        return _math_text(el)
    if tag == _W + "tab":
        return "\t"
    if tag in {_W + "br", _W + "cr"}:
        return "\n"
    if tag == _W + "noBreakHyphen":
        return "-"
    if tag in {_W + "drawing", _W + "pict", _W + "object"}:
        inner = "".join(_paragraph_text(p) + "\n" for p in el.iter(_W + "p"))
        return inner if inner.strip() else IMAGE_MARK
    if tag in {_W + "pPr", _W + "rPr", _MC + "Fallback", _W + "instrText", _W + "delText"}:
        return ""
    if tag == _W + "r":
        v = el.find(f"{_W}rPr/{_W}vertAlign")
        vert = v.get(_W + "val") if v is not None else ""
    return "".join(_run_text(c, vert) for c in el)


def _paragraph_text(p) -> str:
    return "".join(_run_text(c) for c in p)


def _roman(n: int) -> str:
    out = ""
    for v, s in ((100, "c"), (90, "xc"), (50, "l"), (40, "xl"), (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i")):
        while n >= v:
            out, n = out + s, n - v
    return out


class _Numbering:
    """Word stores automatic list numbers outside the text. Without rebuilding
    them, papers that use 'Numbering' for questions/options read as unnumbered."""

    def __init__(self, doc):
        self.levels: dict[str, dict[int, tuple[int, str, str]]] = {}
        self.nums: dict[str, tuple[str, dict[int, int]]] = {}
        self.counters: dict[str, dict[int, int]] = {}
        self.started: set[str] = set()
        self.styles: dict[str, object] = {s.style_id: s.element for s in doc.styles}
        try:
            root = doc.part.numbering_part.element
        except (KeyError, NotImplementedError, AttributeError):
            return
        val = lambda e, name, d: (e.find(_W + name).get(_W + "val") if e.find(_W + name) is not None else d)  # noqa: E731
        for a in root.findall(_W + "abstractNum"):
            self.levels[a.get(_W + "abstractNumId")] = {
                int(lv.get(_W + "ilvl")): (int(val(lv, "start", "1")), val(lv, "numFmt", "decimal"), val(lv, "lvlText", ""))
                for lv in a.findall(_W + "lvl")
            }
        for n in root.findall(_W + "num"):
            overrides = {
                int(o.get(_W + "ilvl")): int(o.find(_W + "startOverride").get(_W + "val"))
                for o in n.findall(_W + "lvlOverride")
                if o.find(_W + "startOverride") is not None
            }
            self.nums[n.get(_W + "numId")] = (val(n, "abstractNumId", ""), overrides)

    def _num_pr(self, p):
        node = p.find(f"{_W}pPr/{_W}numPr")
        style = p.find(f"{_W}pPr/{_W}pStyle")
        sid = style.get(_W + "val") if style is not None else None
        hops = 0
        while node is None and sid in self.styles and hops < 10:
            el = self.styles[sid]
            node = el.find(f"{_W}pPr/{_W}numPr")
            based = el.find(_W + "basedOn")
            sid = based.get(_W + "val") if based is not None else None
            hops += 1
        return node

    def prefix(self, p) -> str:
        node = self._num_pr(p)
        if node is None or node.find(_W + "numId") is None:
            return ""
        num_id = node.find(_W + "numId").get(_W + "val")
        lvl_el = node.find(_W + "ilvl")
        lvl = int(lvl_el.get(_W + "val")) if lvl_el is not None else 0
        abstract, overrides = self.nums.get(num_id, ("", {}))
        levels = self.levels.get(abstract, {})
        if lvl not in levels:
            return ""
        counts = self.counters.setdefault(abstract, {})
        if num_id not in self.started:
            self.started.add(num_id)
            for k, v in overrides.items():
                counts[k] = v - 1
        start, fmt, template = levels[lvl]
        counts[lvl] = counts.get(lvl, start - 1) + 1
        for deeper in [k for k in counts if k > lvl]:
            del counts[deeper]
        if fmt in {"bullet", "none"}:
            return ""

        def render(m):
            k = int(m.group(1)) - 1
            st, f, _ = levels.get(k, (1, "decimal", ""))
            n = counts.get(k, st)
            if f in {"lowerLetter", "upperLetter"}:
                s = chr(97 + (n - 1) % 26) * ((n - 1) // 26 + 1)
            elif f in {"lowerRoman", "upperRoman"}:
                s = _roman(n)
            else:
                return str(n)
            return s.upper() if f.startswith("upper") else s

        return re.sub(r"%(\d)", render, template) + " "


def extract_text_from_docx(path: str) -> str:
    """Paragraphs and tables in true document order, including automatic
    numbering, equations and super/subscripts. Pictures become IMAGE_MARK."""
    import docx

    doc = docx.Document(path)
    numbering = _Numbering(doc)
    parts: list[str] = []

    def paragraph(p) -> str:
        prefix = numbering.prefix(p)
        t = _paragraph_text(p)
        return prefix + t if t.strip() else t

    def walk(container) -> None:
        for el in container:
            if el.tag == _W + "p":
                parts.append(paragraph(el))
            elif el.tag == _W + "tbl":
                for row in el.iter(_W + "tr"):
                    cells = ["\n".join(paragraph(p) for p in tc.iter(_W + "p")).strip() for tc in row.findall(_W + "tc")]
                    parts.append(" | ".join(cells))
            elif el.tag in {_W + "sdt", _W + "sdtContent", _W + "ins", _W + "customXml"}:
                walk(el)

    walk(doc.element.body)
    return "\n".join(parts)


def extract_text_from_pdf(path: str) -> str:
    """Text layer of a PDF; '' when it has none (scanned pages)."""
    try:
        import pdfplumber

        with pdfplumber.open(path) as pdf:
            out = [t for page in pdf.pages if (t := page.extract_text() or "")]
        if out:
            return "\n".join(out)
    except Exception:  # damaged files: give the more tolerant reader a chance
        pass
    from pypdf import PdfReader

    return "\n".join((page.extract_text() or "") for page in PdfReader(path).pages).strip()


def decode_text(data: bytes) -> str:
    """Decode without ever dropping characters (Notepad/Excel save UTF-16 or
    a UTF-8 BOM; old exports are Windows-1252)."""
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return data.decode("utf-16")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")
