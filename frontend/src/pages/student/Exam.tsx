import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Flag,
  Send,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, formatClock, getSessionToken } from "../../lib/api";
import type { ExamQuestion, SessionInfo } from "../../lib/types";
import Modal from "../../components/Modal";

interface SavedAnswer {
  option_id: number | null;
  marked: boolean;
}

const LS_KEY = "mcq_exam_state";

export default function Exam() {
  const navigate = useNavigate();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<number, number | null>>({});
  const [marked, setMarked] = useState<Record<number, boolean>>({});
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  // ---------- load / resume ----------
  useEffect(() => {
    const token = getSessionToken();
    if (!token) {
      navigate("/", { replace: true });
      return;
    }
    (async () => {
      try {
        const s = await api<SessionInfo>(`/public/session/${token}`, { token: null });
        if (s.status === "submitted") {
          navigate("/complete", { replace: true });
          return;
        }
        setSession(s);
        const data = await api<{
          expired: boolean;
          submitted?: boolean;
          questions: ExamQuestion[];
          saved: Record<number, SavedAnswer>;
          remaining_seconds: number | null;
        }>(`/public/session/${token}/questions`, { token: null });
        if (data.expired || data.submitted) {
          navigate("/complete", { replace: true });
          return;
        }
        setQuestions(data.questions);
        setAnswers(Object.fromEntries(data.questions.map((q) => [q.id, data.saved[q.id]?.option_id ?? null])));
        setMarked(Object.fromEntries(data.questions.map((q) => [q.id, data.saved[q.id]?.marked ?? false])));
        const savedIndex = Number(localStorage.getItem(`${LS_KEY}_idx_${token}`) ?? "0");
        setIndex(Math.min(Math.max(0, savedIndex), data.questions.length - 1));
        setRemaining(data.remaining_seconds);
        setLoading(false);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Could not load the examination.");
        setLoading(false);
      }
    })();
  }, [navigate]);

  // ---------- leave-page guard ----------
  useEffect(() => {
    const warning = "Going back or leaving this page now may end your examination account.\n\nYour selected answers are saved and the test will NOT be ended — but the timer keeps running. Prefer staying on the exam.";
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = warning;
      return warning;
    };
    // history guard: intercept browser back with a confirm dialog
    window.history.pushState({ examGuard: 1 }, "");
    const onPopState = () => {
      const stay = !window.confirm(warning + "\n\nOK = leave anyway, Cancel = stay on the exam (recommended).");
      if (stay) window.history.pushState({ examGuard: 1 }, "");
    };
    window.addEventListener("beforeunload", guard);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("beforeunload", guard);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  // persist current index for refresh-resume
  useEffect(() => {
    const token = getSessionToken();
    if (token && questions.length) localStorage.setItem(`${LS_KEY}_idx_${token}`, String(index));
  }, [index, questions.length]);

  // ---------- timer ----------
  useEffect(() => {
    if (remaining === null || session?.status !== "active") return;
    const id = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev === null) return prev;
        if (prev <= 1) {
          window.clearInterval(id);
          void submitExam(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining === null, session?.status]);

  const current = questions[index];

  const saveAnswer = useCallback(async (questionId: number, optionId: number | null, marked: boolean) => {
    const token = getSessionToken();
    if (!token) return {} as Record<string, unknown>;
    try {
      const res = await api<{
        ok?: boolean;
        expired?: boolean;
        remaining_seconds?: number | null;
        is_correct?: boolean | null;
        correct_label?: string | null;
        correct_text?: string | null;
      }>(`/public/session/${token}/answer`, {
        method: "POST",
        body: { question_id: questionId, option_id: optionId, marked },
        token: null,
      });
      if (res.expired) {
        await submitExam(true);
        return {};
      }
      if (res.remaining_seconds !== undefined && res.remaining_seconds !== null) {
        setRemaining(res.remaining_seconds);
      }
      return res;
    } catch (err: unknown) {
      setMessage(err instanceof Error ? err.message : "Could not save the answer. Check your connection and try again.");
      return {};
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- actions ----------
  async function pick(questionId: number, optionId: number) {
    // LOCK: the first option selected on a question can never be changed
    if (answers[questionId] !== undefined && answers[questionId] !== null) {
      setMessage("This answer is locked — your first option selection stands.");
      return;
    }
    setAnswers((prev) => ({ ...prev, [questionId]: optionId }));
    await saveAnswer(questionId, optionId, marked[questionId] ?? false);
  }

  async function toggleMark(questionId: number) {
    const next = !marked[questionId];
    setMarked((prev) => ({ ...prev, [questionId]: next }));
    await saveAnswer(questionId, answers[questionId] ?? null, next);
  }

  function go(delta: number) {
    const next = index + delta;
    if (next >= 0 && next < questions.length) setIndex(next);
  }

  async function submitExam(auto = false) {
    const token = getSessionToken();
    if (!token || submitting) return;
    setSubmitting(true);
    setConfirmOpen(false);
    try {
      await api(`/public/session/${token}/submit`, { method: "POST", body: {}, token: null });
      navigate(auto ? "/complete?auto=1" : "/complete");
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes("already been submitted")) {
        navigate("/complete");
      } else {
        setError(err instanceof Error ? err.message : "Submission failed. Please try again.");
        setSubmitting(false);
      }
    }
  }

  const answeredCount = useMemo(
    () => questions.filter((q) => answers[q.id] !== undefined && answers[q.id] !== null).length,
    [questions, answers]
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted">Loading examination…</div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto mt-24 max-w-md px-4 text-center">
        <AlertTriangle className="mx-auto text-amber-500" size={36} />
        <p className="mt-3 text-sm text-ink">{error}</p>
        <a href="/" className="btn-secondary mt-5">
          Back to home
        </a>
      </div>
    );
  }

  if (!current || !session) return null;

  const lowTime = remaining !== null && remaining <= 300;

  // instant feedback computation for the visible question
  const feedback = (() => {
    const selectedId = answers[current.id];
    if (selectedId === undefined || selectedId === null) return null;
    const correctOpt = current.options.find((o) => o.is_correct);
    if (!correctOpt) return null; // no key — no feedback
    const selectedOpt = current.options.find((o) => o.id === selectedId);
    if (!selectedOpt) return null;
    return { isCorrect: selectedOpt.id === correctOpt.id, selectedOpt, correctOpt };
  })();

  const numberState = (q: ExamQuestion, i: number) => {
    const answered = answers[q.id] !== undefined && answers[q.id] !== null;
    const flagged = marked[q.id];
    if (i === index) return "bg-blue-600 text-white";
    if (flagged && answered) return "bg-amber-100 text-amber-700 border-2 border-amber-400";
    if (flagged) return "bg-amber-100 text-amber-700 border-2 border-dashed border-amber-400";
    if (answered) return "bg-green-100 text-green-700";
    return "border border-line text-ink hover:bg-slate-50";
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {/* header */}
      <header className="sticky top-0 z-20 border-b border-line bg-white print-hide">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-navy">{session.exam_title}</div>
            <div className="text-xs capitalize text-muted">
              {session.student_name} · {session.class_subject.replace(/-/g, " ")} · {session.language}
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <div
              className={`badge ${lowTime ? "bg-red-50 text-red-700" : "bg-blue-50 text-blue-700"} tabular-nums`}
              title="Time remaining"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 3" />
              </svg>
              {remaining !== null ? formatClock(remaining) : "--:--"}
            </div>
            <button className="btn-secondary !px-3 !py-2 lg:hidden" onClick={() => setPanelOpen((v) => !v)} aria-label="Toggle question navigator">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
                <rect x="14" y="14" width="7" height="7" rx="1" />
              </svg>
            </button>
            <button className="btn-primary !px-3 !py-2" onClick={() => setConfirmOpen(true)} disabled={submitting}>
              <Send size={15} />
              <span className="hidden sm:inline">Submit</span>
            </button>
          </div>
        </div>
        {/* progress */}
        <div className="mx-auto max-w-6xl px-4 pb-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>
              Answered <b className="text-navy">{answeredCount}</b> of {questions.length}
            </span>
            <span>
              Question {index + 1} of {questions.length} · {questions.length - answeredCount} remaining
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100">
            <div
              className="h-1.5 rounded-full bg-blue-600 transition-all"
              style={{ width: `${questions.length ? (answeredCount / questions.length) * 100 : 0}%` }}
            />
          </div>
        </div>
      </header>

      {message && (
        <div className="mx-auto mt-3 flex w-full max-w-6xl items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 print-hide">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span className="flex-1">{message}</span>
          <button className="text-amber-700 underline" onClick={() => setMessage("")}>
            Dismiss
          </button>
        </div>
      )}

      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <div className="grid gap-6 lg:grid-cols-[1fr_240px]">
          {/* question card */}
          <section>
            <div className="card p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="badge bg-blue-50 text-blue-700">
                  Question {current.display_number || index + 1} of {questions.length}
                </span>
                <div className="flex items-center gap-2">
                  {current.topic && <span className="badge bg-slate-100 text-muted">{current.topic}</span>}
                  <span className="badge bg-slate-100 text-muted">{current.marks} mark</span>
                </div>
              </div>
              <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-navy">{current.text}</p>

              <div className="mt-5 space-y-2.5">
                {current.options.map((o) => {
                  const selected = answers[current.id] === o.id;
                  let optCls = "border-line bg-white text-ink hover:border-slate-300 hover:bg-slate-50";
                  if (feedback) {
                    if (o.is_correct) optCls = "border-green-500 bg-green-50 text-navy";
                    else if (selected) optCls = "border-red-400 bg-red-50 text-navy";
                  } else if (selected) {
                    optCls = "border-blue-500 bg-blue-50 text-navy";
                  }
                  return (
                    <button
                      key={o.id}
                      onClick={() => pick(current.id, o.id)}
                      className={`flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors ${optCls}`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                          feedback && (o.is_correct || selected)
                            ? o.is_correct
                              ? "border-green-600 bg-green-600 text-white"
                              : "border-red-500 bg-red-500 text-white"
                            : selected
                              ? "border-blue-600 bg-blue-600 text-white"
                              : "border-slate-300 text-muted"
                        }`}
                      >
                        {o.label.toUpperCase()}
                      </span>
                      <span className="flex-1">{o.text}</span>
                      {feedback && o.is_correct && (
                        <CheckCircle2 size={17} className="shrink-0 text-green-600" />
                      )}
                      {feedback && selected && !o.is_correct && <XCircle size={17} className="shrink-0 text-red-500" />}
                    </button>
                  );
                })}
              </div>

              {/* on-spot verdict */}
              {feedback && (
                <div
                  className={`mt-4 flex flex-wrap items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium ${
                    feedback.isCorrect
                      ? "border-green-200 bg-green-50 text-green-700"
                      : "border-red-200 bg-red-50 text-red-700"
                  }`}
                >
                  {feedback.isCorrect ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                  {feedback.isCorrect ? "Correct answer!" : "Incorrect — the correct answer is "}
                  {!feedback.isCorrect && (
                    <span className="font-bold">
                      ({feedback.correctOpt.label.toUpperCase()}) {feedback.correctOpt.text}
                    </span>
                  )}
                  <span className="text-xs font-normal opacity-75">· your answer is locked</span>
                </div>
              )}
            </div>

            {/* nav + mark */}
            <div className="mt-4 flex items-center justify-between gap-3">
              <button className="btn-secondary" onClick={() => go(-1)} disabled={index === 0}>
                <ChevronLeft size={15} /> Previous
              </button>
              <button
                onClick={() => toggleMark(current.id)}
                className={`btn-secondary ${marked[current.id] ? "!border-amber-400 !bg-amber-50 !text-amber-700" : ""}`}
              >
                <Flag size={15} />
                {marked[current.id] ? "Marked for review" : "Mark for review"}
              </button>
              {index < questions.length - 1 ? (
                <button className="btn-secondary" onClick={() => go(1)}>
                  Next <ChevronRight size={15} />
                </button>
              ) : (
                <button className="btn-primary" onClick={() => setConfirmOpen(true)}>
                  Review &amp; Submit
                </button>
              )}
            </div>
          </section>

          {/* navigator */}
          <aside className={`${panelOpen ? "block" : "hidden"} lg:block`}>
            <div className="card sticky top-44 p-4 print-hide">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Question navigator</h3>
              <div className="mt-3 grid grid-cols-8 gap-1.5 sm:grid-cols-10 lg:grid-cols-6">
                {questions.map((q, i) => (
                  <button
                    key={q.id}
                    onClick={() => {
                      setIndex(i);
                      setPanelOpen(false);
                    }}
                    className={`flex h-7 w-7 items-center justify-center rounded-md text-xs font-semibold tabular-nums ${numberState(q, i)}`}
                    title={marked[q.id] ? "Marked for review" : answers[q.id] ? "Answered" : "Not answered"}
                  >
                    {q.display_number || i + 1}
                  </button>
                ))}
              </div>
              <div className="mt-4 space-y-1.5 border-t border-line pt-3 text-xs text-muted">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm bg-green-100" /> Answered
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm border-2 border-dashed border-amber-400 bg-amber-50" /> Marked for review
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm border border-line bg-white" /> Not answered
                </span>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* submit confirmation */}
      <Modal open={confirmOpen} title="Submit examination?" onClose={() => setConfirmOpen(false)}>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-lg border border-green-200 bg-green-50 p-3">
            <CheckCircle2 className="mx-auto text-green-600" size={20} />
            <div className="mt-1 text-lg font-bold text-navy">{answeredCount}</div>
            <div className="text-xs text-muted">Answered</div>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <Flag className="mx-auto text-amber-600" size={20} />
            <div className="mt-1 text-lg font-bold text-navy">{questions.filter((q) => marked[q.id]).length}</div>
            <div className="text-xs text-muted">Marked</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <CircleDashed className="mx-auto text-muted" size={20} />
            <div className="mt-1 text-lg font-bold text-navy">{questions.length - answeredCount}</div>
            <div className="text-xs text-muted">Unanswered</div>
          </div>
        </div>
        <p className="mt-4 text-sm text-muted">
          After submitting, answers cannot be modified and your report will be generated immediately.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-secondary" onClick={() => setConfirmOpen(false)} disabled={submitting}>
            Keep working
          </button>
          <button className="btn-primary" onClick={() => submitExam(false)} disabled={submitting}>
            <Send size={15} /> {submitting ? "Submitting…" : "Submit now"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
