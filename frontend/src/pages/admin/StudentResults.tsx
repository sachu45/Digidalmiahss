import { Download, Printer, Search } from "lucide-react";
import { useEffect, useState } from "react";
import AdminLayout from "../../components/AdminLayout";
import Modal from "../../components/Modal";
import StudentReportView from "../../components/StudentReportView";
import { api, apiUrl, formatDateTime, getAdminToken } from "../../lib/api";
import { printFullReport } from "../../lib/printReport";
import type { FullReport, StudentRow } from "../../lib/types";

export default function StudentResults() {
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState("");
  const [language, setLanguage] = useState("");
  const [status, setStatus] = useState("");
  const [report, setReport] = useState<{ row: StudentRow; data: FullReport } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(q = query, sub = subject, lang = language, s = status) {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ students: StudentRow[] }>(
        `/admin/students?q=${encodeURIComponent(q)}&class_subject=${encodeURIComponent(sub)}&language=${encodeURIComponent(lang)}&status=${encodeURIComponent(s)}`
      );
      setRows(res.students);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    load("", "", "", "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openReport(row: StudentRow) {
    try {
      const data = await api<FullReport>(`/admin/students/report/${row.session_id}`);
      setReport({ row, data });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <AdminLayout>
      <h1 className="text-lg font-bold text-navy">Student Results</h1>
      <p className="text-sm text-muted">All examination sessions and their performance reports, per paper and medium.</p>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      <div className="card mt-5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              className="input pl-9"
              placeholder="Search student name…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load(query, subject, language, status)}
            />
          </div>
          <select className="select" value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="">All class / subjects</option>
            <option value="11th-commerce">11th Commerce</option>
            <option value="12th-commerce">12th Commerce</option>
            <option value="11th-accountancy">11th Accountancy</option>
            <option value="12th-accountancy">12th Accountancy</option>
          </select>
          <select className="select" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">Both mediums</option>
            <option value="english">English</option>
            <option value="tamil">Tamil</option>
          </select>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="submitted">Submitted</option>
            <option value="active">In progress</option>
          </select>
          <button className="btn-secondary !px-3 !py-2" onClick={() => load(query, subject, language, status)} disabled={busy}>
            Search
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[940px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <th className="pb-2 font-medium">Student</th>
                <th className="pb-2 font-medium">Std-Sec</th>
                <th className="pb-2 font-medium">Class / Subject</th>
                <th className="pb-2 font-medium">Medium</th>
                <th className="pb-2 font-medium">Exam date</th>
                <th className="pb-2 font-medium">Total Q</th>
                <th className="pb-2 font-medium">Score</th>
                <th className="pb-2 font-medium">%</th>
                <th className="pb-2 font-medium">C / I / U</th>
                <th className="pb-2 font-medium">Status</th>
                <th className="pb-2 font-medium">Report</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.session_id} className="border-b border-line/60 last:border-0">
                  <td className="py-2.5 pr-2 font-medium text-navy">{r.name}</td>
                  <td className="py-2.5 pr-2 capitalize text-ink">{r.class_subject?.replace(/-/g, " ")}</td>
                  <td className="py-2.5 pr-2 capitalize text-ink">{r.language}</td>
                  <td className="py-2.5 pr-2 text-ink">
                    <span className="font-medium text-navy">{r.standard}</span>
                    <span className="text-muted"> - {r.section}</span>
                  </td>
                  <td className="py-2.5 pr-2 text-ink">{formatDateTime(r.exam_date)}</td>
                  <td className="py-2.5 pr-2 tabular-nums text-ink">{r.report?.total_questions ?? "—"}</td>
                  <td className="py-2.5 pr-2 tabular-nums text-ink">
                    {r.report ? `${r.report.score}/${r.report.total_marks}` : "—"}
                  </td>
                  <td className="py-2.5 pr-2">
                    {r.report ? (
                      <span
                        className={`font-semibold tabular-nums ${
                          r.report.percentage >= 60
                            ? "text-green-600"
                            : r.report.percentage >= 40
                              ? "text-amber-600"
                              : "text-red-600"
                        }`}
                      >
                        {r.report.percentage}%
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-2.5 pr-2 text-xs tabular-nums text-ink">
                    {r.report ? `${r.report.correct} / ${r.report.incorrect} / ${r.report.unanswered}` : "—"}
                  </td>
                  <td className="py-2.5 pr-2">
                    <span
                      className={`badge ${
                        r.status === "submitted" ? "bg-green-50 text-green-700" : "bg-blue-50 text-blue-700"
                      }`}
                      title={r.auto_submitted ? "Auto-submitted on timer expiry" : ""}
                    >
                      {r.status === "submitted" ? (r.auto_submitted ? "auto-submitted" : "submitted") : "in progress"}
                    </span>
                  </td>
                  <td className="py-2.5">
                    {r.report ? (
                      <div className="flex items-center gap-1.5 text-xs">
                        <button className="font-medium text-blue-600 hover:underline" onClick={() => openReport(r)}>
                          View
                        </button>
                        <span className="text-line">·</span>
                        <a
                          className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                          href={apiUrl(`/api/admin/students/report/${r.session_id}/pdf?token=${encodeURIComponent(getAdminToken() ?? "")}`)}
                          download
                        >
                          <Download size={12} /> PDF
                        </a>
                      </div>
                    ) : (
                      <span className="text-xs text-muted">pending</span>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={11} className="py-6 text-center text-xs text-muted">
                    No students found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={report !== null}
        title={`Report — ${report?.data.student_name ?? ""} · ${report?.data.standard ?? ""} Sec ${report?.data.section ?? ""}`}
        onClose={() => setReport(null)}
        width="max-w-3xl"
      >
        {report && (
          <>
            <StudentReportView report={report.data} />
            <div className="mt-4 flex justify-end gap-2 print-hide">
              <button className="btn-secondary" onClick={() => printFullReport(report.data)}>
                <Printer size={15} /> Print
              </button>
              <a className="btn-primary" href={apiUrl(`/api/admin/students/report/${report.row.session_id}/pdf?token=${encodeURIComponent(getAdminToken() ?? "")}`)} download>
                <Download size={15} /> Download PDF
              </a>
            </div>
          </>
        )}
      </Modal>
    </AdminLayout>
  );
}

