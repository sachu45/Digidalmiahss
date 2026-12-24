import { ArrowLeft, Download, Printer, Target, TrendingDown, TrendingUp } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { apiUrl, formatDateTime, formatDuration, getSessionToken } from "../../lib/api";
import { loadReport } from "../../lib/phoneStore";
import { themeFor } from "../../lib/theme";
import type { FullReport } from "../../lib/types";

const RESULT_STYLES: Record<string, { text: string; label: string }> = {
  correct: { text: "text-green-700", label: "Correct" },
  incorrect: { text: "text-red-700", label: "Incorrect" },
  unanswered: { text: "text-amber-700", label: "Unanswered" },
  key_missing: { text: "text-amber-700", label: "No key" },
};

export default function StudentReportPage() {
  const navigate = useNavigate();
  const [report, setReport] = useState<FullReport | null>(null);
  const [error, setError] = useState("");
  const token = getSessionToken();

  useEffect(() => {
    if (!token) {
      navigate("/", { replace: true });
      return;
    }
    loadReport(token)
      .then(setReport)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Could not load the report.")
      );
  }, [token, navigate]);

  if (error)
    return (
      <div className="mx-auto mt-24 max-w-md px-4 text-center">
        <p className="text-sm text-ink">{error}</p>
        <a href="/" className="btn-secondary mt-5">
          Back to home
        </a>
      </div>
    );
  if (!report)
    return <div className="flex min-h-screen items-center justify-center text-sm text-muted">Loading report…</div>;

  const summary = [
    { label: "Total questions", value: report.total_questions },
    { label: "Correct", value: report.correct, cls: "text-green-600" },
    { label: "Incorrect", value: report.incorrect, cls: "text-red-600" },
    { label: "Unanswered", value: report.unanswered + report.key_missing, cls: "text-amber-600" },
    { label: "Total marks", value: report.total_marks },
    { label: "Marks obtained", value: report.marks_obtained, cls: "text-theme" },
    { label: "Percentage", value: `${report.percentage}%`, cls: "text-theme" },
    { label: "Time taken", value: formatDuration(report.duration_seconds) },
  ];

  return (
    <div data-theme={themeFor(report.subject_code).id} className="min-h-screen bg-white">
      <header className="border-b border-line print-hide">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <button className="btn-secondary !px-3 !py-2" onClick={() => navigate("/")}>
            <ArrowLeft size={15} /> Exit
          </button>
          <div className="flex gap-2">
            <a
              className="btn-secondary !px-3 !py-2"
              href={apiUrl(`/api/public/session/${token}/report/pdf`)}
              target="_blank"
              rel="noreferrer"
              download
            >
              <Download size={15} /> PDF
            </a>
            <button className="btn-primary !px-3 !py-2" onClick={() => window.print()}>
              <Printer size={15} /> Print
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-xl font-bold text-navy">Individual Performance Report</h1>
        <p className="mt-1 text-sm text-muted">{report.exam_title}</p>

        {/* Student information */}
        <section className="mt-5 grid gap-3 rounded-xl border border-line p-5 sm:grid-cols-2">
          <InfoRow label="Student name" value={report.student_name} />
          <InfoRow label="Examination ID" value={`EXM-${String(report.exam_id).padStart(5, "0")}`} />
          <InfoRow label="Examination date" value={formatDateTime(report.exam_date)} />
          <InfoRow label="Class / Subject" value={`${report.class_subject.replace(/-/g, " ")} (${report.language})`} />
        </section>

        {/* Performance summary */}
        <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-muted">Performance summary</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {summary.map((s) => (
            <div key={s.label} className="rounded-lg border border-line p-3 text-center">
              <div className={`text-lg font-bold text-navy ${s.cls ?? ""}`}>{s.value}</div>
              <div className="mt-0.5 text-xs text-muted">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Insights */}
        <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-muted">Performance insights</h2>
        <div className="mt-3 rounded-xl border border-line p-5">
          <div className="flex flex-wrap gap-3">
            <span className="badge bg-theme-soft text-theme">Overall: {report.performance_level}</span>
            <span className="badge bg-slate-100 text-muted">Score: {report.percentage}%</span>
            <span className="badge bg-slate-100 text-muted">Accuracy: {report.accuracy}%</span>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <InsightList
              icon={<TrendingUp size={15} className="text-green-600" />}
              title="Areas performed well"
              items={report.strong_topics}
              empty="—"
            />
            <InsightList
              icon={<TrendingDown size={15} className="text-red-500" />}
              title="Topics requiring improvement"
              items={report.weak_topics}
              empty="—"
            />
          </div>
          <p className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-muted">
            <Target size={14} className="mt-0.5 shrink-0 text-theme" />
            Scores are computed deterministically by comparing your responses with the official answer
            key. Accuracy is calculated over the questions you attempted.
          </p>
        </div>

        {/* Question analysis */}
        <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-muted">Question analysis</h2>
        <div className="mt-3 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-slate-50 text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-2.5 font-medium">Q#</th>
                <th className="px-4 py-2.5 font-medium">Question</th>
                <th className="px-4 py-2.5 font-medium">Your answer</th>
                <th className="px-4 py-2.5 font-medium">Correct answer</th>
                <th className="px-4 py-2.5 font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {report.question_analysis.map((row, i) => {
                const style = RESULT_STYLES[row.result];
                return (
                  <tr key={row.question_id} className={i % 2 ? "bg-slate-50/50" : ""}>
                    <td className="px-4 py-2.5 align-top font-medium tabular-nums text-navy">
                      {row.display_number}
                    </td>
                    <td className="px-4 py-2.5 align-top text-ink">{row.question}</td>
                    <td className="px-4 py-2.5 align-top text-ink">
                      {row.student_text ? (
                        <span>
                          ({row.student_label?.toUpperCase()}) {row.student_text}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 align-top text-ink">
                      {row.correct_text ? (
                        <span>
                          ({row.correct_label?.toUpperCase()}) {row.correct_text}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className={`px-4 py-2.5 align-top font-medium ${style?.text}`}>
                      {style?.label ?? row.result}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-sm font-medium text-navy">{value || "—"}</span>
    </div>
  );
}

function InsightList({
  icon,
  title,
  items,
  empty,
}: {
  icon: ReactNode;
  title: string;
  items: { topic: string; correct: number; total: number; accuracy: number }[];
  empty: string;
}) {
  return (
    <div className="rounded-lg border border-line p-4">
      <h3 className="flex items-center gap-2 text-sm font-medium text-navy">
        {icon}
        {title}
      </h3>
      {items.length === 0 ? (
        <p className="mt-2 text-xs text-muted">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-1 text-xs text-ink">
          {items.map((t) => (
            <li key={t.topic} className="flex justify-between gap-2">
              <span>{t.topic}</span>
              <span className="tabular-nums text-muted">
                {t.correct}/{t.total} ({t.accuracy}%)
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

