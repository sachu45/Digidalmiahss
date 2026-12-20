import { CheckCircle2, ClipboardList, Download } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, apiUrl, formatDuration, getSessionToken } from "../../lib/api";
import type { ReportSummary } from "../../lib/types";

export default function ExamComplete() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [auto, setAuto] = useState(false);
  const token = getSessionToken();

  useEffect(() => {
    if (!token) {
      navigate("/", { replace: true });
      return;
    }
    api<ReportSummary>(`/public/session/${token}/report`, { token: null })
      .then(setSummary)
      .catch(() => {
        /* still being graded server-side; retry shortly */
        setTimeout(() => {
          api<ReportSummary>(`/public/session/${token}/report`, { token: null }).then(setSummary);
        }, 1500);
      });
    if (new URLSearchParams(window.location.search).get("auto")) setAuto(true);
  }, [token, navigate]);

  if (!summary) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-sm text-muted">
        Preparing your result…
      </div>
    );
  }

  const stats = [
    { label: "Correct", value: summary.correct, cls: "text-green-600" },
    { label: "Incorrect", value: summary.incorrect, cls: "text-red-600" },
    { label: "Unanswered", value: summary.unanswered, cls: "text-amber-600" },
    { label: "Percentage", value: `${summary.percentage}%`, cls: "text-blue-600" },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <main className="mx-auto w-full max-w-2xl px-4 py-12">
        <div className="text-center">
          <CheckCircle2 className="mx-auto text-green-600" size={48} />
          <h1 className="mt-4 text-2xl font-bold text-navy">Examination submitted</h1>
          <p className="mt-2 text-sm text-muted">
            {auto
              ? "Time expired — the examination was submitted automatically and evaluated against the answer key."
              : "Your answers were evaluated automatically against the official answer key."}
          </p>
        </div>

        <div className="card mt-8 p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-4">
            <div>
              <h2 className="text-sm font-semibold text-navy">{summary.exam_title}</h2>
              <p className="mt-0.5 text-xs text-muted">
                {summary.student_name} · {`${summary.class_subject.replace(/-/g, " ")} · ${summary.language}`} level
              </p>
            </div>
            <div className="text-right">
              <div className="text-3xl font-bold text-blue-700">{summary.percentage}%</div>
              <div className="text-xs text-muted">
                {summary.marks_obtained} / {summary.total_marks} marks · {summary.performance_level}
              </div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="rounded-lg border border-line p-3 text-center">
                <div className={`text-xl font-bold ${s.cls}`}>{s.value}</div>
                <div className="mt-0.5 text-xs text-muted">{s.label}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
            <span>Accuracy on attempted questions: {summary.accuracy}%</span>
            <span>Time taken: {formatDuration(summary.duration_seconds)}</span>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <a href={apiUrl(`/api/public/session/${token}/report/pdf`)} className="btn-secondary" download>
            <Download size={15} /> Download PDF report
          </a>
          <button className="btn-primary" onClick={() => navigate("/report")}>
            <ClipboardList size={15} /> View full report
          </button>
        </div>
        <p className="mt-6 text-center text-xs text-muted">
          Your report is stored permanently — you can return to this page at any time.
        </p>
      </main>
    </div>
  );
}

