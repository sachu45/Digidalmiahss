import { ArrowLeft, Clock, FileText, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import ThemedPage from "../../components/exam/ThemeBackdrop";
import { api, ApiError, getSessionToken } from "../../lib/api";
import { loadSitting } from "../../lib/phoneStore";
import { themeFor } from "../../lib/theme";
import type { SessionInfo } from "../../lib/types";

export default function ExamWarning() {
  const navigate = useNavigate();
  const passedOn = useLocation().state as SessionInfo | null; // from the start page: nothing to ask the server
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const token = getSessionToken();
    if (!token) {
      navigate("/", { replace: true });
      return;
    }
    if (loadSitting(token)) {
      navigate("/exam", { replace: true });
      return;
    }
    if (passedOn?.token === token && !attempt) {
      setSession(passedOn);
      return;
    }
    api<SessionInfo>(`/public/session/${token}`, { token: null })
      .then((s) => {
        if (s.status === "submitted") navigate("/complete", { replace: true });
        else if (s.started_at) navigate("/exam", { replace: true });
        else setSession(s);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.temporary) setError(err.message);
        else navigate("/", { replace: true });
      });
  }, [navigate, attempt, passedOn]);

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

  if (!session)
    return (
      <div className="p-10 text-center text-base text-ink">
        {error || "Loading…"}
        {error && (
          <button
            className="btn-primary mx-auto mt-5 flex min-h-[48px] px-6"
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
  const theme = themeFor(session.subject_code);

  const rules = [
    "The countdown timer starts the moment you click Confirm — it cannot be paused.",
    "All questions of the paper will be shown, one at a time. You may navigate freely between them.",
    "Choose carefully: your first choice is final. You immediately see whether it is correct or incorrect.",
    "Answers are saved automatically. If the page reloads or the connection drops, your answers and timer are restored.",
    "Mark questions for review and revisit them any time before submitting.",
    "You may submit early. When the timer reaches zero, the exam is submitted automatically.",
    "Once submitted, answers cannot be modified and your result report is generated.",
  ];

  return (
    <ThemedPage theme={themeFor(session.subject_code).id}>
      <header className="border-b-4 border-theme-mark bg-theme-deep">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-2.5">
          <button className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-2 text-sm font-medium text-white hover:bg-white/10" onClick={() => navigate("/")}>
            <ArrowLeft size={15} /> Back
          </button>
          <span className="min-w-0 truncate text-sm text-white/80">
            Student: <b className="text-white">{session.student_name}</b>
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-3 py-4 sm:px-4 sm:py-8">
        <div className="card p-5 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-theme text-white">
              <theme.Icon size={22} aria-hidden />
            </div>
            <div>
              <h1 className="text-lg font-bold text-navy">Before you begin your examination</h1>
              <p className="text-xs text-muted">Please read the instructions carefully.</p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-lg border border-line p-3 text-center">
              <FileText size={18} className="mx-auto text-theme" />
              <div className="mt-1 text-lg font-bold text-navy">{session.total_questions}</div>
              <div className="text-xs text-muted">Questions</div>
            </div>
            <div className="rounded-lg border border-line p-3 text-center">
              <Clock size={18} className="mx-auto text-theme" />
              <div className="mt-1 text-lg font-bold text-navy">{session.duration_minutes}</div>
              <div className="text-xs text-muted">Minutes</div>
            </div>
            <div className="rounded-lg border border-line p-3 text-center">
              <Play size={18} className="mx-auto text-theme" />
              <div className="mt-1 text-lg font-bold text-navy">1</div>
              <div className="text-xs text-muted">Mark per question</div>
            </div>
          </div>

          <div className="mt-4 rounded-lg border-l-4 border-theme bg-theme-soft px-4 py-3 text-sm">
            <div className="font-semibold text-navy">{session.exam_title}</div>
            <div className="mt-0.5 text-xs capitalize text-muted">
              {session.class_subject.replace(/-/g, " ")} · {session.language} medium
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
            {rules.map((rule, i) => (
              <div key={i} className="flex gap-2.5 text-[15px] leading-snug text-ink">
                <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-theme text-[11px] font-bold text-white">
                  {i + 1}
                </span>
                <span>{rule}</span>
              </div>
            ))}
          </div>

          {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

          <button className="btn-theme mt-6 w-full" onClick={confirm} disabled={busy}>
            {busy ? "Starting the examination…" : "Confirm — Start Examination"}
          </button>
          <p className="mt-2 text-center text-xs text-muted">
            The timer only starts after you confirm.
          </p>
        </div>
      </main>
    </ThemedPage>
  );
}
