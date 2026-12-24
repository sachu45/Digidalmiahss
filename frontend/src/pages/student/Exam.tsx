import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, CloudOff, Flag, LayoutGrid, Send } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import ExamTimer from "../../components/exam/ExamTimer";
import QuestionCard, { type Feedback } from "../../components/exam/QuestionCard";
import QuestionPalette from "../../components/exam/QuestionPalette";
import ThemedPage from "../../components/exam/ThemeBackdrop";
import Sheet from "../../components/Sheet";
import { AnswerSync, type AnswerResult, type SyncState } from "../../lib/answerSync";
import { api, ApiError, getSessionToken } from "../../lib/api";
import { themeFor } from "../../lib/theme";
import type { ExamQuestion, SessionInfo } from "../../lib/types";

const indexKey = (token: string) => `mcq_exam_state_idx_${token}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface PaperResponse {
  expired?: boolean;
  submitted?: boolean;
  questions: ExamQuestion[];
  saved: Record<number, { option_id: number | null; marked: boolean }>;
  remaining_seconds: number | null;
}

type Open = "" | "palette" | "submit" | "leave";

export default function Exam() {
  const navigate = useNavigate();
  const token = getSessionToken();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<number, number | null>>({});
  const [marked, setMarked] = useState<Record<number, boolean>>({});
  const [feedback, setFeedback] = useState<Record<number, Feedback>>({});
  const [index, setIndex] = useState(0);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState<Open>("");
  const [sync, setSync] = useState<{ state: SyncState; waiting: number }>({ state: "saved", waiting: 0 });
  const [submit, setSubmit] = useState<{ busy: boolean; auto: boolean; error: string }>({ busy: false, auto: false, error: "" });
  const queue = useRef<AnswerSync | null>(null);
  const submitting = useRef(false);
  const leaving = useRef(false);

  const finish = useCallback(
    (auto: boolean) => {
      leaving.current = true;
      queue.current?.stop(true);
      if (token) localStorage.removeItem(indexKey(token));
      navigate(auto ? "/complete?auto=1" : "/complete", { replace: true });
    },
    [navigate, token]
  );

  const applyResults = useCallback((results: AnswerResult[]) => {
    const checked: Record<number, Feedback> = {};
    for (const r of results) {
      if (r.ok && r.option_id != null) {
        checked[r.question_id] = { correct_option_id: r.correct_option_id ?? null, explanation: r.explanation };
      } else if (!r.ok && r.option_id != null) {
        // answered earlier on another device: the first answer stands
        setAnswers((a) => ({ ...a, [r.question_id]: r.option_id! }));
        setNotice(r.detail ?? "");
      } else if (!r.ok) {
        setNotice(r.detail ?? "One answer could not be saved.");
      }
    }
    setFeedback((f) => ({ ...f, ...checked }));
  }, []);

  // ---------- load or resume ----------
  useEffect(() => {
    if (!token) {
      navigate("/", { replace: true });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const s = await api<SessionInfo>(`/public/session/${token}`, { token: null });
        if (cancelled) return;
        if (s.status === "submitted") return finish(s.auto_submitted);
        const askedAt = Date.now();
        const data = await api<PaperResponse>(`/public/session/${token}/questions`, { token: null });
        if (cancelled) return;
        if (data.expired || data.submitted) return finish(!!data.expired);

        const picked: Record<number, number | null> = {};
        const flags: Record<number, boolean> = {};
        const known: Record<number, Feedback> = {};
        for (const q of data.questions) {
          picked[q.id] = data.saved[q.id]?.option_id ?? null;
          flags[q.id] = data.saved[q.id]?.marked ?? false;
          if (picked[q.id] !== null) {
            known[q.id] = { correct_option_id: q.options.find((o) => o.is_correct)?.id ?? null, explanation: q.explanation };
          }
        }
        queue.current?.stop();
        const sender = new AnswerSync(token, {
          onResults: applyResults,
          onState: (state, waiting) => setSync({ state, waiting }),
          onClosed: () => finish(false),
          onDeadline: setDeadline,
        });
        queue.current = sender;
        for (const p of sender.waiting()) {
          picked[p.question_id] ??= p.option_id;
          flags[p.question_id] = p.marked;
        }
        setAnswers(picked);
        setMarked(flags);
        setFeedback(known);
        setQuestions(data.questions);
        const last = Number(localStorage.getItem(indexKey(token))) || 0;
        setIndex(Math.min(Math.max(0, last), Math.max(0, data.questions.length - 1)));
        if (data.remaining_seconds !== null) setDeadline(askedAt + data.remaining_seconds * 1000);
        setSession(s);
        setLoadError("");
        void sender.flush();
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) navigate("/", { replace: true });
        else setLoadError(err instanceof Error ? err.message : "Could not load the examination.");
      }
    })();
    return () => {
      cancelled = true;
      queue.current?.stop();
    };
  }, [token, attempt, navigate, finish, applyResults]);

  const ready = !!session && questions.length > 0;

  useEffect(() => {
    if (ready && token) localStorage.setItem(indexKey(token), String(index));
  }, [ready, token, index]);

  // ---------- submission ----------
  const submitExam = useCallback(
    async (auto: boolean) => {
      if (!token || submitting.current) return;
      submitting.current = true;
      setSubmit({ busy: true, auto, error: "" });
      for (let tries = 1; ; tries += 1) {
        try {
          await api(`/public/session/${token}/submit`, {
            method: "POST",
            token: null,
            body: { answers: queue.current?.waiting() ?? [] },
          });
          return finish(auto);
        } catch (err) {
          if (err instanceof ApiError && err.temporary && tries < 3) {
            await wait(tries * 1500);
            continue;
          }
          submitting.current = false;
          setSubmit({ busy: false, auto, error: err instanceof Error ? err.message : "Submission failed." });
          return;
        }
      }
    },
    [token, finish]
  );

  // ---------- connection and visibility ----------
  const retrySubmit = submit.error !== "";
  useEffect(() => {
    const online = () => {
      if (loadError) setAttempt((n) => n + 1);
      else if (retrySubmit) void submitExam(submit.auto);
      else void queue.current?.flush();
    };
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [loadError, retrySubmit, submit.auto, submitExam]);

  useEffect(() => {
    if (!ready || !token) return;
    const resync = async () => {
      if (document.visibilityState !== "visible") return;
      void queue.current?.flush();
      const askedAt = Date.now();
      try {
        const s = await api<SessionInfo>(`/public/session/${token}`, { token: null, timeoutMs: 10_000 });
        if (s.status === "submitted") finish(s.auto_submitted);
        else if (s.remaining_seconds !== null) setDeadline(askedAt + s.remaining_seconds * 1000);
      } catch {
        /* the running countdown stays valid */
      }
    };
    document.addEventListener("visibilitychange", resync);
    return () => document.removeEventListener("visibilitychange", resync);
  }, [ready, token, finish]);

  // ---------- leave-page guard ----------
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (!ready) return;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const hold = () => window.history.pushState({ ...window.history.state, examGuard: 1 }, "");
    if (!window.history.state?.examGuard) hold();
    // Back closes an open sheet, otherwise it asks before leaving
    const onPopState = () => {
      if (leaving.current) return;
      hold();
      setOpen(openRef.current ? "" : "leave");
    };
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("popstate", onPopState);
    };
  }, [ready]);

  // ---------- actions ----------
  const go = useCallback((next: number) => {
    setIndex(next);
    setOpen("");
    window.scrollTo({ top: 0 });
  }, []);

  const counts = useMemo(() => {
    const answered = questions.filter((q) => answers[q.id] != null).length;
    return { answered, left: questions.length - answered, marked: questions.filter((q) => marked[q.id]).length };
  }, [questions, answers, marked]);
  const ids = useMemo(() => questions.map((q) => q.id), [questions]);

  if (!ready) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center text-base text-ink">
        {loadError || session ? (
          <>
            <AlertTriangle className="text-amber-500" size={36} aria-hidden />
            <p role="alert">{loadError || "This paper has no questions yet. Please tell your teacher."}</p>
            <p className="text-sm text-muted">Your saved answers are safe.</p>
            <button className="btn-primary min-h-[48px] px-6" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
            <a href="/" className="p-3 text-sm text-blue-700 underline">
              Back to home
            </a>
          </>
        ) : (
          <p role="status">Loading examination…</p>
        )}
      </div>
    );
  }

  const theme = themeFor(session.subject_code);
  const current = questions[index];
  const total = questions.length;
  const isLast = index === total - 1;
  const offline = sync.state === "offline";

  function pick(optionId: number) {
    const chosen = answers[current.id];
    if (chosen != null) {
      if (chosen !== optionId) setNotice("This answer is locked. Your first choice is final.");
      return;
    }
    setNotice("");
    setAnswers((a) => ({ ...a, [current.id]: optionId }));
    queue.current?.queue(current.id, { option_id: optionId, marked: marked[current.id] ?? false });
  }

  function toggleMark() {
    const next = !marked[current.id];
    setMarked((m) => ({ ...m, [current.id]: next }));
    queue.current?.queue(current.id, { option_id: answers[current.id] ?? null, marked: next });
  }

  const palette = (
    <QuestionPalette
      ids={ids}
      isAnswered={(id) => answers[id] != null}
      isMarked={(id) => !!marked[id]}
      current={index}
      onSelect={go}
    />
  );
  const timeOver = submit.auto;

  return (
    <ThemedPage code={session.subject_code}>
      <header className="sticky top-0 z-20 bg-theme-deep text-white print-hide">
        <div className="mx-auto flex max-w-6xl items-center gap-2.5 px-3 pb-1 pt-2 sm:px-4 short:pt-1">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-theme">
            <theme.Icon size={20} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-semibold leading-tight">{session.exam_title}</h1>
            <p className="truncate text-xs capitalize text-white/80">
              {session.class_subject.replace(/-/g, " ")} · {session.language}
              <span className="hidden sm:inline"> · {session.student_name}</span>
            </p>
          </div>
          <button className="hidden min-h-[44px] items-center gap-1.5 px-2 text-sm font-semibold text-white short:flex" onClick={() => setOpen("submit")}>
            <Send size={15} aria-hidden /> Submit exam
          </button>
          {deadline !== null && <ExamTimer deadline={deadline} onExpire={() => void submitExam(true)} />}
        </div>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 sm:px-4 short:hidden">
          <p className="text-sm text-white/90">
            <b className="tabular-nums text-white">{counts.answered}</b> of <span className="tabular-nums">{total}</span> answered
          </p>
          <button
            className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-white underline decoration-white/50 underline-offset-4 hover:decoration-white"
            onClick={() => setOpen("submit")}
          >
            <Send size={15} aria-hidden /> Submit exam
          </button>
        </div>
        <div
          className="h-1 bg-white/20"
          role="progressbar"
          aria-label="Questions answered"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={counts.answered}
        >
          <div className="h-1 bg-theme-mark" style={{ width: `${(counts.answered / total) * 100}%` }} />
        </div>
      </header>

      {offline && (
        <div role="status" className="bg-amber-100 px-4 py-2.5 text-sm text-amber-950">
          <span className="mx-auto flex max-w-6xl items-start gap-2">
            <CloudOff size={17} className="mt-0.5 shrink-0" aria-hidden />
            No connection. {sync.waiting === 1 ? "1 answer is" : `${sync.waiting} answers are`} kept on this phone and will be sent
            automatically. Keep going.
          </span>
        </div>
      )}

      <div className="mx-auto w-full max-w-6xl px-3 pb-28 pt-3 sm:px-4 sm:pt-6 lg:pb-10">
        {notice && (
          <div role="alert" className="mb-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 py-1 pl-4 pr-1 text-sm text-amber-950">
            <span className="flex-1 py-1.5">{notice}</span>
            <button className="min-h-[44px] rounded-lg px-3 font-semibold" onClick={() => setNotice("")}>
              OK
            </button>
          </div>
        )}
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <main>
            <QuestionCard
              question={current}
              number={index + 1}
              total={total}
              lang={session.language === "tamil" ? "ta" : "en"}
              selected={answers[current.id] ?? null}
              marked={!!marked[current.id]}
              feedback={feedback[current.id]}
              offline={offline}
              onPick={pick}
              onToggleMark={toggleMark}
            />

            {/* thumb-reach bar on phones, plain row under the card on desktop */}
            <nav
              aria-label="Question navigation"
              className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 print-hide lg:static lg:mt-5 lg:border-0 lg:bg-transparent lg:p-0"
            >
              <div className="mx-auto flex max-w-2xl items-stretch gap-2 lg:max-w-none lg:justify-between">
                <button className="btn-theme-outline !px-3 lg:!px-5" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous question">
                  <ChevronLeft size={20} aria-hidden /> <span className="hidden min-[400px]:inline">Prev</span>
                </button>
                <button
                  className="flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center rounded-xl bg-slate-100 px-1 text-navy lg:hidden"
                  onClick={() => setOpen("palette")}
                  aria-label={`Question ${index + 1} of ${total}. ${counts.answered} answered, ${counts.left} not answered, ${counts.marked} marked. Open question list`}
                >
                  <span className="flex items-center gap-1.5 text-sm font-bold tabular-nums">
                    <LayoutGrid size={14} aria-hidden /> {index + 1} / {total}
                  </span>
                  <span className="text-xs tabular-nums text-ink">
                    {counts.left} left{counts.marked > 0 && ` · ${counts.marked} marked`}
                  </span>
                </button>
                {isLast ? (
                  <button className="btn-theme !px-4 lg:!px-6" onClick={() => setOpen("submit")}>
                    Finish <Send size={17} aria-hidden />
                  </button>
                ) : (
                  <button className="btn-theme !px-4 lg:!px-6" onClick={() => go(index + 1)} aria-label="Next question">
                    Next <ChevronRight size={20} aria-hidden />
                  </button>
                )}
              </div>
            </nav>
          </main>

          <aside aria-label="Question list" className="sticky top-32 hidden max-h-[calc(100vh-9rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-card print-hide lg:block">
            {palette}
          </aside>
        </div>
      </div>

      {open === "palette" && (
        <Sheet
          title="All questions"
          tall
          onClose={() => setOpen("")}
          footer={
            <button className="btn-theme w-full" onClick={() => setOpen("submit")}>
              <Send size={17} aria-hidden /> Submit exam
            </button>
          }
        >
          {palette}
        </Sheet>
      )}

      {open === "submit" && !timeOver && (
        <Sheet
          title="Submit your exam?"
          onClose={submit.busy ? undefined : () => setOpen("")}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <button className="btn-theme-outline" onClick={() => setOpen("")} disabled={submit.busy}>
                Go back
              </button>
              <button className="btn-theme" onClick={() => void submitExam(false)} disabled={submit.busy}>
                {submit.busy ? "Submitting…" : submit.error ? "Try again" : "Submit now"}
              </button>
            </div>
          }
        >
          <dl className="grid grid-cols-3 gap-2 text-center">
            {(
              [
                ["Answered", counts.answered, <CheckCircle2 key="i" className="mx-auto text-green-700" size={20} aria-hidden />],
                ["Not answered", counts.left, <CircleDashed key="i" className="mx-auto text-slate-500" size={20} aria-hidden />],
                ["Marked", counts.marked, <Flag key="i" className="mx-auto text-theme-mark" size={20} aria-hidden />],
              ] as const
            ).map(([label, value, icon]) => (
              <div key={label} className="flex flex-col-reverse rounded-xl border border-slate-200 px-1 py-3">
                <dt className="text-xs text-ink">{label}</dt>
                <dd>
                  {icon}
                  <span className="mt-0.5 block text-2xl font-bold tabular-nums text-navy">{value}</span>
                </dd>
              </div>
            ))}
          </dl>
          {counts.left > 0 && (
            <p className="mt-4 text-base font-medium text-navy">
              {counts.left === 1 ? "1 question has" : `${counts.left} questions have`} no answer.
            </p>
          )}
          <p className="mt-2 text-sm text-ink">You cannot change anything after submitting. Your result appears immediately.</p>
          {submit.error && (
            <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900">
              Not submitted yet. {submit.error} Your answers are safe, and the exam is sent as soon as the connection returns.
            </p>
          )}
        </Sheet>
      )}

      {open === "leave" && (
        <Sheet
          title="Leave the exam?"
          onClose={() => setOpen("")}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <button
                className="btn-theme-outline"
                onClick={() => {
                  leaving.current = true;
                  navigate("/", { replace: true });
                }}
              >
                Leave
              </button>
              <button className="btn-theme" onClick={() => setOpen("")}>
                Stay
              </button>
            </div>
          }
        >
          <p className="text-base text-ink">
            Your answers are saved, but <b className="text-navy">the timer keeps running</b>. You can come back from the home page until
            time is over.
          </p>
        </Sheet>
      )}

      {timeOver && (
        <Sheet
          title="Time is over"
          footer={
            submit.error ? (
              <button className="btn-theme w-full" onClick={() => void submitExam(true)} disabled={submit.busy}>
                Try again
              </button>
            ) : undefined
          }
        >
          <p role="status" className="text-base text-ink">
            {submit.error
              ? `Your exam could not be sent yet. ${submit.error} Keep this page open.`
              : "Submitting your answers…"}
          </p>
        </Sheet>
      )}
    </ThemedPage>
  );
}
