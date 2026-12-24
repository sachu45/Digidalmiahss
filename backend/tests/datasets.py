"""Generates realistic question papers with a known truth, in every format."""
import csv
import io
import random

TAMIL = [
    ("கூட்டாண்மை ஒப்பாவணம் இல்லாதபோது இலாபம் பகிரப்படும் விகிதம் எது", ["சம விகிதம்", "முதல் விகிதம்", "3:2:1", "எதுவுமில்லை"]),
    ("₹ 10,000 முதலுக்கு 12% வட்டி எவ்வளவு", ["₹ 1,200", "₹ 1,000", "₹ 120", "₹ 12,000"]),
]
ENGLISH = [
    ("Which account records depreciation of ₹ 2,50,000 @ 10% p.a.", ["Real account", "Nominal account", "Personal account", "None of these"]),
    ("If x² + 2x − 15 = 0 and x > 0, the profit (in lakhs) is", ["3", "5", "−5", "½"]),
    ("Gross profit = Sales − Cost of goods sold; “Sales” < ₹ 5,000 & COGS ≥ ₹ 3,500. Margin is at most", ["30%", "≤ 1,500", "√2 × 1,000", "5.5 lakhs"]),
    (
        "A trader in Chennai imports goods worth $ 12,500 from Müller & Söhne GmbH, pays 18% GST, insures them in "
        "transit, stores them in a bonded warehouse for three months and finally sells them through a chain of retail "
        "outlets. Considering every hindrance of trade that was removed on the way, which of the following statements "
        "describes the aids to trade that were used",
        [
            "Transport, insurance and warehousing — which remove the hindrances of place, risk and time respectively",
            "Only banking, because foreign exchange was involved in the whole of the transaction from the beginning",
            "Only advertising",
            "Both (a) and (b)",
        ],
    ),
    ("Statement I: Capital is a liability. Statement II: Cash is an asset. Choose", ["Only I", "Only II", "I and II", "Neither I nor II"]),
]


def dataset(n: int, *, tamil=True, seed=7) -> list[dict]:
    rnd = random.Random(seed)
    pool = ENGLISH + (TAMIL if tamil else [])
    out = []
    for i in range(1, n + 1):
        text, options = pool[(i - 1) % len(pool)]
        out.append(
            {
                "number": str(i),
                "text": f"{text} (case {i})?",
                "options": dict(zip("abcd", options)),
                "answer": rnd.choice("abcd"),
                "explanation": f"Because rule {i} applies." if i % 3 == 0 else "",
            }
        )
    return out


def to_xlsx(rows) -> bytes:
    import openpyxl

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["No", "Question", "Option A", "Option B", "Option C", "Option D", "Answer", "Explanation"])
    for r in rows:
        ws.append([r["number"], r["text"], *(r["options"].get(k, "") for k in "abcd"), r["answer"].upper(), r["explanation"]])
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def to_csv(rows, encoding="utf-8-sig") -> bytes:
    s = io.StringIO(newline="")
    w = csv.writer(s)
    w.writerow(["Question No", "Question", "A", "B", "C", "D", "Correct Answer", "Explanation"])
    for r in rows:
        w.writerow([r["number"], r["text"], *(r["options"].get(k, "") for k in "abcd"), r["answer"], r["explanation"]])
    return s.getvalue().encode(encoding)


def lines(rows, *, key="end", label="({})", number="{}. ") -> list[str]:
    out = ["HALF YEARLY EXAMINATION – STRESS PAPER"]
    for r in rows:
        out.append(number.format(r["number"]) + r["text"])
        out += [f"{label.format(k)} {v}" for k, v in r["options"].items()]
        if key == "inline":
            out.append(f"Answer: ({r['answer']})")
            if r["explanation"]:
                out.append("Explanation: " + r["explanation"])
    if key == "end":
        out.append("ANSWER KEY")
        out += [f"{r['number']}. ({r['answer']})" for r in rows]
    return out


def to_txt(rows, **kw) -> bytes:
    return "\n".join(lines(rows, **kw)).encode("utf-8")


def to_docx(rows, **kw) -> bytes:
    import docx

    d = docx.Document()
    for line in lines(rows, **kw):
        d.add_paragraph(line)
    b = io.BytesIO()
    d.save(b)
    return b.getvalue()


def to_pdf(rows, **kw) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.utils import simpleSplit
    from reportlab.pdfgen import canvas

    b = io.BytesIO()
    c = canvas.Canvas(b, pagesize=A4)
    y = 800
    for line in lines(rows, **kw):
        for part in simpleSplit(line, "Helvetica", 10, 500):
            if y < 50:
                c.showPage()
                y = 800
            c.setFont("Helvetica", 10)
            c.drawString(40, y, part)
            y -= 14
    c.save()
    return b.getvalue()
