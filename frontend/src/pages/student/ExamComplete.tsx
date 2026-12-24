import { CheckCircle2, ClipboardList, Download } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import ThemedPage from "../../components/exam/ThemeBackdrop";
import { ApiError, apiUrl, formatDuration, getSessionToken } from "../../lib/api";
import { loadReport } from "../../lib/phoneStore";
import { themeFor } from "../../lib/theme";
import type { ReportSummary } from "../../lib/types";

export default function ExamComplete() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [auto, setAuto] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const token = getSessionToken();

  useEffect(() => {
    if (!token) {
      navigate("/", { replace: true });
      return;
    }
    loadReport(token)
      .then(setSummary)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) navigate("/", { replace: true });
        else setError(err instanceof Error ? err.message : "Could not load your result.");
      });
    if (new URLSearchParams(window.location.search).get("auto")) setAuto(true);
  }, [token, navigate, attempt]);

  if (!summary) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-white px-6 text-center text-base text-ink">
        {error || "Preparing your result…"}
        {error && (
          <button
            className="btn-primary min-h-[48px] px-6"
            onClick={() => {
              setError("");
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        )}
      </div>
    );
  }

  const stats = [
    { label: "Correct", value: summary.correct, cls: "text-green-600" },
    { label: "Incorrect", value: summary.incorrect, cls: "text-red-600" },
    { label: "Unanswered", value: summary.unanswered, cls: "text-amber-600" },
    { label: "Percentage", value: `${summary.percentage}%`, cls: "text-theme" },
  ];

  return (
    <ThemedPage theme={themeFor(summary.subject_code).id}>
      <div className="h-2 border-b-4 border-theme-mark bg-theme-deep" />
      <main className="mx-auto w-full max-w-2xl px-3 py-8 sm:px-4 sm:py-12">
        <div className="text-center">
          <CheckCircle2 className="anim-pop mx-auto text-green-600" size={56} />
          <h1 className="mt-4 text-2xl font-bold text-navy">Examination submitted</h1>
          <p className="mt-2 text-sm text-muted">
            {auto
              ? "Time expired — the examination was submitted automatically and evaluated against the answer key."
              : "Your answers were evaluated automatically against the official answer key."}
          </p>
        </div>

        <div className="card mt-6 p-5 sm:mt-8 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-4">
            <div>
              <h2 className="text-sm font-semibold text-navy">{summary.exam_title}</h2>
              <p className="mt-0.5 text-xs text-muted">
                {summary.student_name} · {`${summary.class_subject.replace(/-/g, " ")} · ${summary.language}`} level
              </p>
            </div>
            <div className="text-right">
              <div className="text-3xl font-bold text-theme">{summary.percentage}%</div>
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
          <a href={apiUrl(`/api/public/session/${token}/report/pdf`)} className="btn-theme-outline w-full sm:w-auto" download>
            <Download size={15} /> Download PDF report
          </a>
          <button className="btn-theme w-full sm:w-auto" onClick={() => navigate("/report")}>
            <ClipboardList size={15} /> View full report
          </button>
        </div>
        <p className="mt-6 text-center text-xs text-muted">
          Your report is stored permanently — you can return to this page at any time.
        </p>
      </main>
    </ThemedPage>
  );
}

