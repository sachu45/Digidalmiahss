import { GraduationCap, Languages, ShieldCheck, Timer } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, getSessionToken, setSessionToken } from "../../lib/api";
import { EXAM_COMBOS } from "../../lib/types";
import type { ExamInfo, SessionInfo } from "../../lib/types";

export default function Welcome() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [standard, setStandard] = useState("");
  const [section, setSection] = useState("");
  const [examKey, setExamKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<ExamInfo>({ available: false, combos: {}, valid_keys: [] });
  const [resumable, setResumable] = useState<SessionInfo | null>(null);

  useEffect(() => {
    api<ExamInfo>("/public/exam-info", { token: null })
      .then(setInfo)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load the examinations."));
    const token = getSessionToken();
    if (token) {
      api<SessionInfo>(`/public/session/${token}`, { token: null })
        .then((session) => {
          if (session.status === "active") setResumable(session);
        })
        .catch((err) => {
          // only when the server says it is gone — a lost connection must not
          // throw away an examination in progress
          if (err instanceof ApiError && err.status === 404) setSessionToken(null);
        });
    }
  }, []);

  async function startExam(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Please enter your full name to continue.");
      return;
    }
    if (!standard) {
      setError("Please select your standard.");
      return;
    }
    if (!section.trim()) {
      setError("Please enter your section.");
      return;
    }
    if (!examKey) {
      setError("Please select your class, subject and language.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const session = await api<SessionInfo>("/public/session", {
        method: "POST",
        body: { student_name: trimmed, standard, section, exam_key: examKey },
        token: null,
      });
      setSessionToken(session.token);
      navigate("/warning");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not start the examination.");
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
            <GraduationCap size={20} />
          </div>
          <div>
            <div className="text-sm font-semibold text-navy">MCQ Examination Platform</div>
            <div className="text-xs text-muted">Online assessment</div>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-3 py-6 sm:px-4 sm:py-10">
        <div className="card p-5 sm:p-8">
          <h1 className="text-2xl font-bold text-navy">Welcome to your online examination</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Enter your full name and select your class, subject and medium below.
          </p>

          {resumable && (
            <div className="mt-4 flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
              <div className="text-sm text-navy">
                You have an examination in progress as <b>{resumable.student_name}</b>.
              </div>
              <a href="/warning" className="-my-2 inline-flex min-h-[44px] shrink-0 items-center px-3 text-sm font-semibold text-blue-700 underline">
                Resume
              </a>
            </div>
          )}

          <form onSubmit={startExam} className="mt-6" noValidate>
            <label className="label" htmlFor="name">
              Full name
            </label>
            <input
              id="name"
              className="input"
              placeholder="e.g. Priya Raman"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              disabled={busy}
            />

            {/* Standard & Section */}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div>
                <label className="label text-xs" htmlFor="standard">
                  Standard
                </label>
                <select
                  id="standard"
                  className="input"
                  value={standard}
                  onChange={(e) => {
                    const s = e.target.value;
                    setStandard(s);
                    if (examKey && !examKey.startsWith(s)) setExamKey("");
                  }}
                  disabled={busy}
                >
                  <option value="">— Select —</option>
                  <option value="11th">11th Standard</option>
                  <option value="12th">12th Standard</option>
                </select>
              </div>
              <div>
                <label className="label text-xs" htmlFor="section">
                  Section
                </label>
                <input
                  id="section"
                  className="input"
                  placeholder="e.g. A"
                  maxLength={6}
                  value={section}
                  onChange={(e) => setSection(e.target.value.toUpperCase())}
                  disabled={busy}
                />
              </div>
            </div>

            <label className="label mt-5" htmlFor="combo">
              <span className="inline-flex items-center gap-1.5">
                <Languages size={14} /> Class, subject &amp; medium
              </span>
            </label>
            <select
              id="combo"
              className="input"
              value={examKey}
              onChange={(e) => setExamKey(e.target.value)}
              disabled={busy}
            >
              <option value="">— Select your examination —</option>
              {EXAM_COMBOS.filter((combo) => !standard || combo.key.startsWith(standard + "-")).map((combo) => {
                const paper = info.combos[combo.key];
                const has = !!paper;
                return (
                  <option key={combo.key} value={combo.key} disabled={!has}>
                    {combo.label}
                    {has ? `  (${paper.question_count} questions)` : "  — no paper published"}
                  </option>
                );
              })}
            </select>

            {examKey && info.combos[examKey] && (
              <div className="mt-3 rounded-lg border border-line bg-slate-50 px-4 py-3 text-sm">
                <div className="font-semibold text-navy">{info.combos[examKey].title}</div>
                <div className="mt-0.5 text-xs text-muted">
                  {info.combos[examKey].question_count} questions ·{" "}
                  {info.combos[examKey].duration_minutes ?? 30} minutes · instant answer feedback
                </div>
              </div>
            )}

            {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
            <button className="btn-primary mt-5 min-h-[48px] w-full text-base" type="submit" disabled={busy}>
              {busy ? "Preparing your examination…" : "Proceed"}
            </button>
          </form>

          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-4 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Timer size={14} /> Timed examination
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={14} /> Answers are saved automatically
            </span>
            <span className="inline-flex items-center gap-1.5">
              <GraduationCap size={14} /> Instant result report
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
