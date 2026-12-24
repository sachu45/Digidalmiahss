"""Extraction engine: files in, questions out (no database)."""
import io

import docx
import pytest
from conftest import SAMPLES
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls

from app.services import extract as x
from app.services import tabular


def parse(text):
    paper, key = x.split_paper_and_key(text)
    questions, _ = x.parse_mcq_text(paper)
    return questions, x.parse_answer_key_text(key)


@pytest.mark.parametrize(
    "name,count,keys",
    [
        ("11th_Commerce_154_Shuffled_MCQs.docx", 154, 153),
        ("11th_Commerce_Live.docx", 154, 153),
        ("12th_Accountancy_English_98_MCQs.docx", 98, 98),
        ("12th_Accountancy_Tamil_98_MCQs.docx", 98, 98),
        ("Mock_10_Questions.docx", 10, 10),
    ],
)
def test_real_school_papers(name, count, keys):
    questions, key = parse(x.extract_text_from_docx(str(SAMPLES / name)))
    assert [q.number for q in questions] == [str(i) for i in range(1, count + 1)]
    assert all(list(q.options) == ["a", "b", "c", "d"] and all(q.options.values()) for q in questions)
    assert len(key) == keys


def test_decimal_values_are_not_option_labels():
    q = parse("1. Interest period?\n(a) 5.5 months\n(b) 12 months\n(c) 6.5 months\n(d) 6 months")[0][0]
    assert q.options == {"a": "5.5 months", "b": "12 months", "c": "6.5 months", "d": "6 months"}


ABCD = {"a": "p", "b": "q", "c": "r", "d": "s"}


@pytest.mark.parametrize(
    "body",
    [
        "(a) p\n(b) q\n(c) r\n(d) s",
        "(a) p (b) q (c) r (d) s",
        "(A) p\t(B) q\n(C) r\t(D) s",
        "a) p\nb) q\nc) r\nd) s",
        "A. p  B. q  C. r  D. s",
        "[a] p\n[b] q\n[c] r\n[d] s",
        "(1) p\n(2) q\n(3) r\n(4) s",
        "1) p\n2) q\n3) r\n4) s",
        "1. p\n2. q\n3. r\n4. s",
        "(அ) p\n(ஆ) q\n(இ) r\n(ஈ) s",
        "அ) p\nஆ) q\nஇ) r\nஈ) s",
        "(A) p\nb) q\nc. r\n(d) s",
    ],
)
def test_every_option_style(body):
    text = "\n".join(f"{n}. Question {n}?\n{body}" for n in range(1, 13))
    questions, _ = parse(text)
    assert [q.number for q in questions] == [str(n) for n in range(1, 13)]
    assert all(q.options == ABCD and q.text == f"Question {q.number}?" for q in questions)


@pytest.mark.parametrize("fmt", ["{}. ", "{}.", "{}) ", "Q{}. ", "Q.{} ", "Question {}: ", "{}.\n"])
def test_every_question_number_style(fmt):
    text = "\n".join(fmt.format(n) + f"What is item {n}?\n(a) p\n(b) q\n(c) r\n(d) s" for n in range(1, 121))
    questions, _ = parse(text)
    assert [(q.number, q.text) for q in questions] == [(str(n), f"What is item {n}?") for n in range(1, 121)]


@pytest.mark.parametrize(
    "stem",
    [
        "In part (c) of the ledger, the balance is?",
        "Consider: (1) stock is an asset (2) a loan is a liability. Which is right?",
        "Consider (a) stock (b) loan. Which is right?",
        "Arrange in order:\n1. Journal\n2. Ledger\n3. Trial balance\n4. Final accounts",
        "Who prepares the answer key?",
        "Rates of 2.5% and 5. Which is higher, e.g. for a loan?",
        "Assertion (A): Cash is real.\nReason (R): It is tangible.",
    ],
)
def test_labels_inside_question_text_survive(stem):
    text = "\n".join(f"{n}. {stem}\n(a) p\n(b) q\n(c) r\n(d) s" for n in range(1, 6)) + "\nANSWER KEY\n1. (a) 2. (b) 3. (c) 4. (d) 5. (a)"
    questions, key = parse(text)
    assert len(questions) == 5 and len(key) == 5
    assert all(q.text == stem and q.options == ABCD for q in questions)


def test_option_text_referring_to_other_options():
    q = parse("1. Pick?\n(a) x\n(b) y\n(c) both (a) and (b)\n(d) neither (a) nor (b)")[0][0]
    assert q.options == {"a": "x", "b": "y", "c": "both (a) and (b)", "d": "neither (a) nor (b)"}


@pytest.mark.parametrize("heading", ["ANSWER KEY", "Answers:", "விடைக்குறிப்பு", "TEACHER COPY – ANSWER KEY", "விடைகள்", ""])
def test_key_section_headings(heading):
    body = "\n".join(f"{n}. Q{n}?\n(a) p\n(b) q\n(c) r\n(d) s" for n in range(1, 9))
    questions, key = parse(f"{body}\n{heading}\n1. (b)   2. (d)   3. (a)\n4. (c)  5. (அ)  6. (ஆ)\n7. (இ)  8. (ஈ)")
    assert len(questions) == 8
    assert key == [("1", "b"), ("2", "d"), ("3", "a"), ("4", "c"), ("5", "a"), ("6", "b"), ("7", "c"), ("8", "d")]


def test_inline_answers_and_explanations():
    text = (
        "1. One?\n(a) p\n(b) q\n(c) r\n(d) s\nAnswer: b\nExplanation: First line\nsecond line\n"
        "2. Two?\n(a) p\n(b) q\n(c) r\n(d) s   Ans: (c)\n"
        "3. Three?\n(a) p\n(b) q\n(c) r\n(d) s\nவிடை: (ஈ)\nவிளக்கம்: காரணம்\n"
        "4. Four?\n(a) p\n(b) q\n(c) r\n(d) s\nCorrect answer: r\n5. Five?\n(a) p\n(b) q\nAnswer: z"
    )
    q = parse(text)[0]
    assert [i.answer for i in q] == ["b", "c", "d", "c", None]
    assert q[0].explanation == "First line\nsecond line" and q[2].explanation == "காரணம்"
    assert all(i.options == ABCD for i in q[:4]) and q[4].answer_raw == "z"


def test_numbers_repeated_or_missing_are_kept():
    text = "\n".join(f"{n}. Item {i}?\n(a) p\n(b) q" for i, n in enumerate([1, 2, 2, 5, 6]))
    questions, warnings = x.parse_mcq_text(text)
    assert [q.number for q in questions] == ["1", "2", "2.2", "5", "6"]
    assert any("Duplicate question number" in w for w in warnings)


def _docx(build) -> str:
    import tempfile

    d = docx.Document()
    build(d)
    f = tempfile.NamedTemporaryFile(suffix=".docx", delete=False)
    d.save(f)
    f.close()
    return x.extract_text_from_docx(f.name)


def test_docx_automatic_numbering():
    def build(d):
        numbering = d.part.numbering_part.element
        for aid, fmt, txt in ((90, "decimal", "%1."), (91, "lowerLetter", "(%1)")):
            numbering.insert(0, parse_xml(
                f'<w:abstractNum {nsdecls("w")} w:abstractNumId="{aid}"><w:lvl w:ilvl="0"><w:start w:val="1"/>'
                f'<w:numFmt w:val="{fmt}"/><w:lvlText w:val="{txt}"/></w:lvl></w:abstractNum>'))
        numbering.append(parse_xml(f'<w:num {nsdecls("w")} w:numId="900"><w:abstractNumId w:val="90"/></w:num>'))

        def add(text, num):
            p = d.add_paragraph(text)
            p._p.get_or_add_pPr().append(parse_xml(f'<w:numPr {nsdecls("w")}><w:ilvl w:val="0"/><w:numId w:val="{num}"/></w:numPr>'))

        for n in range(1, 31):
            numbering.append(parse_xml(
                f'<w:num {nsdecls("w")} w:numId="{1000 + n}"><w:abstractNumId w:val="91"/>'
                f'<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>'))
            add(f"Auto question {n}?", 900)
            for v in "pqrs":
                add(v, 1000 + n)

    questions, _ = parse(_docx(build))
    assert [(q.number, q.text) for q in questions] == [(str(n), f"Auto question {n}?") for n in range(1, 31)]
    assert all(q.options == ABCD for q in questions)


def test_docx_powers_equations_tables_and_pictures():
    m = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"'

    def build(d):
        p = d.add_paragraph("1. If x")
        p.add_run("2").font.superscript = True
        p.add_run(" = CO")
        p.add_run("2").font.subscript = True
        p.add_run(" on the 5")
        p.add_run("th").font.superscript = True
        p._p.append(parse_xml(f"<m:oMath {m}><m:f><m:num><m:r><m:t>a+b</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>"))
        row = d.add_table(rows=1, cols=2).rows[0].cells
        row[0].text, row[1].text = "(a) p", "(b) q"
        d.add_paragraph("2. After the table?")
        d.add_paragraph("(a) p")
        d.add_paragraph("(b) q")
        from PIL import Image

        img = io.BytesIO()
        Image.new("RGB", (4, 4)).save(img, "PNG")
        img.seek(0)
        d.paragraphs[-3].add_run().add_picture(img)

    q = parse(_docx(build))[0]
    assert q[0].text == "If x² = CO₂ on the 5th(a+b)/2" and q[0].options == {"a": "p", "b": "q"}
    assert q[1].has_image and not q[0].has_image and x.IMAGE_MARK not in q[1].text


def test_text_encodings():
    s = "1. ரூபாய் ₹ 5?"
    assert x.decode_text(s.encode("utf-16")) == s
    assert x.decode_text(s.encode("utf-8-sig")) == s
    assert x.decode_text("café – £5".encode("cp1252")) == "café – £5"


def _csv(tmp_path, text):
    f = tmp_path / "q.csv"
    f.write_text(text, encoding="utf-8")
    return tabular.parse_question_table(str(f), ".csv")


def test_csv_answers_by_letter_number_or_text(tmp_path):
    qs, warnings, _ = _csv(
        tmp_path,
        'Question,A,B,C,D,Answer,Difficulty\n"Say ""hi"", ok?",p,q,r,s,B,easy\nTwo?,p,q,r,s,3,\nThree?,Cash,Bank,Loan,Debt,Loan,\nFour?,4,3,2,1,1,\nFive?,p,q,r,s,Z,\n',
    )
    assert [q.answer for q in qs] == ["b", "c", "c", None, None]  # row 4 is ambiguous, row 5 invalid
    assert qs[0].text == 'Say "hi", ok?' and qs[0].number == "1"
    assert any("Difficulty" in w for w in warnings)


def test_spreadsheet_without_headings_is_explained(tmp_path):
    with pytest.raises(tabular.ImportFormatError, match="column headings"):
        _csv(tmp_path, "foo,bar\n1,2\n")


def test_xlsx_shows_cells_as_the_teacher_sees_them(tmp_path):
    import openpyxl

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["School name and term heading"])
    ws.append(["Question", "Option A", "Option B", "Option C", "Option D", "Answer"])
    ws.append(["GST rate?", 0.18, 5, 2.5, "nil", "A"])
    ws["A3"].number_format = "0%"
    ws["B3"].number_format = "0%"
    wb.save(tmp_path / "q.xlsx")
    qs, _, title = tabular.parse_question_table(str(tmp_path / "q.xlsx"), ".xlsx")
    assert qs[0].options == {"a": "18%", "b": "5", "c": "2.5", "d": "nil"} and title.startswith("School")
