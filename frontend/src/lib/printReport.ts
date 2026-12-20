import type { FullReport } from "./types";
import { formatDateTime } from "./api";

const RESULT_STYLES: Record<string, { color: string; label: string }> = {
  correct: { color: "#16a34a", label: "Correct" },
  incorrect: { color: "#dc2626", label: "Incorrect" },
  unanswered: { color: "#d97706", label: "Unanswered" },
  key_missing: { color: "#d97706", label: "No key" },
};

/** Opens a self-contained print view of the report and triggers the print dialog. */
export function printFullReport(report: FullReport) {
  const esc = (s: unknown) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const rows = report.question_analysis
    .map(
      (r) => `<tr>
        <td>${esc(r.display_number)}</td>
        <td>${esc(r.question.slice(0, 200))}</td>
        <td>${r.student_text ? `(${esc((r.student_label || "").toUpperCase())}) ${esc(r.student_text)}` : "—"}</td>
        <td>${r.correct_text ? `(${esc((r.correct_label || "").toUpperCase())}) ${esc(r.correct_text)}` : "—"}</td>
        <td style="color:${RESULT_STYLES[r.result]?.color ?? "#334155"};font-weight:700">${RESULT_STYLES[r.result]?.label ?? r.result}</td>
      </tr>`
    )
    .join("");

  const summaryCell = (label: string, value: string | number) => `
    <td style="border:1px solid #cbd5e1;padding:6px 8px;text-align:center">
      <div style="font-size:15px;font-weight:700;color:#0f172a">${esc(value)}</div>
      <div style="font-size:10px;color:#64748b">${esc(label)}</div>
    </td>`;

  const html = `<!doctype html><html><head><meta charset="utf-8">
  <title>Report — ${esc(report.student_name)}</title>
  <style>
    body{font-family:"Segoe UI",Arial,sans-serif;color:#0f172a;margin:24px}
    h1{font-size:18px;margin:0 0 2px}
    h2{font-size:12px;text-transform:uppercase;color:#64748b;margin:18px 0 6px;letter-spacing:.05em}
    .sub{font-size:11px;color:#64748b;margin:0}
    hr{border:none;border-top:2px solid #2563eb;margin:8px 0 12px}
    table{border-collapse:collapse;width:100%}
    .info td{border:1px solid #cbd5e1;padding:5px 8px;font-size:11px}
    .info .h{background:#f1f5f9;font-weight:600;width:110px}
    thead th{background:#2563eb;color:#fff;font-size:10px;text-transform:uppercase;padding:5px 8px;text-align:left}
    tbody td{border:1px solid #cbd5e1;padding:4px 8px;font-size:10px;vertical-align:top}
  </style></head><body>
  <h1>Individual Performance Report</h1>
  <p class="sub">${esc(report.exam_title)}</p><hr>
  <table class="info">
    <tr><td class="h">Student name</td><td>${esc(report.student_name)}</td><td class="h">Examination ID</td><td>EXM-${String(report.exam_id).padStart(5, "0")}</td></tr>
    <tr><td class="h">Standard / Section</td><td>${esc(report.standard || "—")} - Sec ${esc(report.section || "—")}</td><td class="h">Exam date</td><td>${esc(formatDateTime(report.exam_date))}</td></tr>
    <tr><td class="h">Class / Subject</td><td>${esc(report.class_subject)} (${esc(report.language)})</td><td class="h">Time taken</td><td>${Math.floor(report.duration_seconds / 60)}m ${report.duration_seconds % 60}s</td></tr>
    <tr><td class="h">Overall result</td><td>${esc(report.performance_level)}</td><td class="h">Percentage</td><td>${report.percentage}%</td></tr>
  </table>

  <h2>Performance summary</h2>
  <table style="width:auto"><tr>
    ${summaryCell("Total", report.total_questions)}
    ${summaryCell("Correct", report.correct)}
    ${summaryCell("Incorrect", report.incorrect)}
    ${summaryCell("Unanswered", report.unanswered + report.key_missing)}
    ${summaryCell("Marks", `${report.marks_obtained}/${report.total_marks}`)}
    ${summaryCell("Percentage", `${report.percentage}%`)}
    ${summaryCell("Accuracy", `${report.accuracy}%`)}
  </tr></table>

  <h2>Insights</h2>
  <table class="info">
    <tr><td class="h">Strong areas</td><td>${esc((report.strong_topics.length ? report.strong_topics : []).map((t) => `${t.topic} ${t.correct}/${t.total} (${t.accuracy}%)`).join(", ") || "—")}</td></tr>
    <tr><td class="h">To improve</td><td>${esc(report.weak_topics.map((t) => `${t.topic} ${t.correct}/${t.total} (${t.accuracy}%)`).join(", ") || "—")}</td></tr>
  </table>

  <h2>Question analysis</h2>
  <table><thead><tr><th>Q#</th><th>Question</th><th>Selected</th><th>Correct</th><th>Result</th></tr></thead>
  <tbody>${rows}</tbody></table>

  <p style="font-size:9px;color:#64748b;margin-top:12px">Score computed deterministically against the official answer key · ${esc(new Date().toLocaleString())}</p>
  </body></html>`;

  const w = window.open("", "_blank", "width=920,height=760");
  if (!w) {
    alert("Please allow pop-ups for this site to print the report.");
    return;
  }
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}
