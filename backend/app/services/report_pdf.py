"""PDF rendering of individual student reports (ReportLab, offline)."""
import io
from datetime import datetime, timezone
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

NAVY = colors.HexColor("#0f172a")
BLUE = colors.HexColor("#2563eb")
LIGHT = colors.HexColor("#f1f5f9")
GREEN = colors.HexColor("#16a34a")
RED = colors.HexColor("#dc2626")
AMBER = colors.HexColor("#d97706")


def _fmt_duration(seconds: int) -> str:
    m, s = divmod(max(0, int(seconds or 0)), 60)
    return f"{m}m {s}s"


def _fmt_dt(dt) -> str:
    if not dt:
        return "—"
    if isinstance(dt, str):
        return dt
    if dt.tzinfo:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt.strftime("%d %b %Y, %H:%M UTC")


def build_report_pdf(data: dict) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=15 * mm,
        rightMargin=15 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"Examination Report — {data['student_name']}",
    )
    styles: dict = getSampleStyleSheet()
    h1 = ParagraphStyle("H1", parent=styles["Title"], textColor=NAVY, fontSize=16, spaceAfter=2)
    sub = ParagraphStyle("Sub", parent=styles["Normal"], textColor=colors.HexColor("#475569"), fontSize=9)
    h2 = ParagraphStyle("H2", parent=styles["Heading2"], textColor=NAVY, fontSize=12, spaceBefore=10, spaceAfter=4)
    cell = ParagraphStyle("Cell", parent=styles["Normal"], fontSize=8, leading=10)
    cellb = ParagraphStyle("CellB", parent=cell, fontName="Helvetica-Bold")

    story = [
        Paragraph("Individual Performance Report", h1),
        Paragraph(escape(data.get("exam_title", "Examination")), sub),
        HRFlowable(width="100%", color=BLUE, thickness=1.2, spaceBefore=6, spaceAfter=8),
        Paragraph("Student Information", h2),
    ]

    info = Table(
        [
            ["Student name", data["student_name"], "Examination ID", f"EXM-{data['exam_id']:05d}"],
            ["Examination date", _fmt_dt(data["exam_date"]), "Class / Subject", (str(data.get("class_subject", "")) + " (" + str(data.get("language", "")) + ")")],
            ["Standard", str(data.get("standard", "")) + " - Section " + str(data.get("section", "")), "Time taken", _fmt_duration(data["duration_seconds"])],
            ["Status", data["performance_level"] or "Completed", "Marks", (str(data.get("marks_obtained", 0)) + " / " + str(data.get("total_marks", 0)))],
        ],
        colWidths=[32 * mm, 62 * mm, 32 * mm, 44 * mm],
    )
    info.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("BACKGROUND", (0, 0), (0, -1), LIGHT),
                ("BACKGROUND", (2, 0), (2, -1), LIGHT),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(info)

    story.append(Paragraph("Performance Summary", h2))
    summary = Table(
        [
            ["Total questions", "Correct", "Incorrect", "Unanswered", "Total marks", "Obtained", "Percentage"],
            [
                str(data["total_questions"]),
                str(data["correct"]),
                str(data["incorrect"]),
                str(data["unanswered"] + data["key_missing"]),
                f"{data['marks_obtained']:.0f} / {data['total_marks']:.0f}",
                f"{data['marks_obtained']:.2f}",
                f"{data['percentage']:.1f}%",
            ],
        ],
        colWidths=[24 * mm, 18 * mm, 20 * mm, 24 * mm, 32 * mm, 26 * mm, 26 * mm],
    )
    summary.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("BACKGROUND", (0, 0), (-1, 0), BLUE),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(summary)

    story.append(Paragraph("Performance Insights", h2))
    insight_lines = [
        f"Overall performance: <b>{data['performance_level']}</b> ({data['percentage']:.1f}%) &nbsp;|&nbsp; "
        f"Accuracy on attempted questions: <b>{data['accuracy']:.1f}%</b>",
    ]
    strong = data.get("strong_topics") or []
    weak = data.get("weak_topics") or []
    if strong:
        insight_lines.append(
            "Strong areas: " + ", ".join(f"{escape(s['topic'])} ({s['accuracy']:.0f}%)" for s in strong[:5])
        )
    else:
        insight_lines.append("Strong areas: —")
    if weak:
        insight_lines.append(
            "Areas requiring improvement: " + ", ".join(f"{escape(w['topic'])} ({w['accuracy']:.0f}%)" for w in weak[:5])
        )
    else:
        insight_lines.append("Areas requiring improvement: —")
    for line in insight_lines:
        style = ParagraphStyle("In", parent=styles["Normal"], fontSize=8.5, leading=12, textColor=NAVY)
        story.append(Paragraph(line, style))
        story.append(Spacer(1, 2))

    story.append(Paragraph("Question Analysis", h2))
    head = ["#", "Question", "Your answer", "Correct", "Result"]
    rows = [head]
    for q in data.get("question_analysis", []):
        result_text = {
            "correct": "Correct",
            "incorrect": "Incorrect",
            "unanswered": "Unanswered",
            "key_missing": "No key",
        }.get(q["result"], q["result"])
        rows.append(
            [
                q["display_number"],
                Paragraph(escape(q["question"][:160]), cell),
                Paragraph(escape(q["student_text"] or "—"), cell),
                Paragraph(escape(q["correct_text"] or "—"), cell),
                result_text,
            ]
        )
    table = Table(rows, colWidths=[10 * mm, 82 * mm, 30 * mm, 30 * mm, 18 * mm], repeatRows=1)
    style = [
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("BACKGROUND", (0, 0), (-1, 0), LIGHT),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]
    for i, q in enumerate(data.get("question_analysis", []), start=1):
        color = {"correct": GREEN, "incorrect": RED, "unanswered": AMBER, "key_missing": AMBER}.get(q["result"])
        if color:
            style.append(("TEXTCOLOR", (4, i), (4, i), color))
            style.append(("FONTNAME", (4, i), (4, i), "Helvetica-Bold"))
    table.setStyle(TableStyle(style))
    story.append(table)

    story.append(Spacer(1, 8))
    story.append(
        Paragraph(
            f"Generated by MCQ Examination Platform on {_fmt_dt(datetime.now(timezone.utc))} — "
            "scores are computed deterministically against the official answer key.",
            sub,
        )
    )
    doc.build(story)
    return buf.getvalue()
