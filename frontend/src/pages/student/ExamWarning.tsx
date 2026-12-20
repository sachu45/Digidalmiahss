import { AlertTriangle, ArrowLeft, Clock, FileText, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, getSessionToken } from "../../lib/api";
import type { SessionInfo } from "../../lib/types";

export default function ExamWarning() {
  const navigate = useNavigate();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = getSessionToken();
    if (!token) {
      navigate("/", { replace: true });
      return;
    }
    api<SessionInfo>(`/public/session/${token}`, { token: null })
      .then((s) => {
        if (s.status === "submitted") navigate("/complete", { replace: true });
        else if (s.started_at) navigate("/exam", { replace: true });
        else setSession(s);
      })
      .catch(() => navigate("/", { replace: true }));
  }, [navigate]);

  async function confirm() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await api(`/public/session/${session.token}/begin`, { method: "POST", body: {}, token: null });
      navigate("/exam");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not start the examination.");
      setBusy(false);
    }
  }

  if (!session) return <div className="p-10 text-center text-sm text-muted">Loading…</div>;

  const rules = [
    "The countdown timer starts the moment you click Confirm — it cannot be paused.",
    "All questions of the paper will be shown, one at a time. You may navigate freely between them.",
    "Your selected option is checked on the spot — you will immediately see whether it is correct or incorrect.",
    "Answers are saved automatically. If the page reloads, your answers and timer are restored.",
    "Mark questions for review and revisit them any time before submitting.",
    "You may submit early. When the timer reaches zero, the exam is submitted automatically.",
    "Once submitted, answers cannot be modified and your result report is generated.",
  ];

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
          <button className="btn-secondary !px-3 !py-2" onClick={() => navigate("/")}>
            <ArrowLeft size={15} /> Back
          </button>
          <span className="text-sm text-muted">
            Student: <b className="text-navy">{session.student_name}</b>
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 py-8">
        <div className="card p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-navy">Before you begin your examination</h1>
              <p className="text-xs text-muted">Please read the instructions carefully.</p>
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-line p-3 text-center">
              <FileText size={18} className="mx-auto text-blue-600" />
              <div className="mt-1 text-lg font-bold text-navy">{session.total_questions}</div>
              <div className="text-xs text-muted">Questions</div>
            </div>
            <div className="rounded-lg border border-line p-3 text-center">
              <Clock size={18} className="mx-auto text-blue-600" />
              <div className="mt-1 text-lg font-bold text-navy">{session.duration_minutes}</div>
              <div className="text-xs text-muted">Minutes</div>
            </div>
            <div className="rounded-lg border border-line p-3 text-center">
              <Play size={18} className="mx-auto text-blue-600" />
              <div className="mt-1 text-lg font-bold text-navy">1</div>
              <div className="text-xs text-muted">Mark per question</div>
            </div>
          </div>

          <div className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-sm">
            <div className="font-semibold text-navy">{session.exam_title}</div>
            <div className="mt-0.5 text-xs capitalize text-muted">
              {session.class_subject.replace(/-/g, " ")} · {session.language} medium
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
            {rules.map((rule, i) => (
              <div key={i} className="flex gap-2.5 text-sm text-ink">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                  {i + 1}
                </span>
                <span>{rule}</span>
              </div>
            ))}
          </div>

          {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

          <button className="btn-primary mt-6 w-full !py-3 text-base" onClick={confirm} disabled={busy}>
            {busy ? "Starting the examination…" : "Confirm — Start Examination"}
          </button>
          <p className="mt-2 text-center text-xs text-muted">
            The timer only starts after you confirm.
          </p>
        </div>
      </main>
    </div>
  );
}
