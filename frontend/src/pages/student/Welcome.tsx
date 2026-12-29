import { GraduationCap, Languages, ShieldCheck, Timer } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import BackgroundPicker from "../../components/exam/BackgroundPicker";
import ThemedPage, { LoginBanner } from "../../components/exam/ThemeBackdrop";
import { api, ApiError, getSessionToken, setSessionToken } from "../../lib/api";
import { loadExamInfo, read, write } from "../../lib/phoneStore";
import { themeFor } from "../../lib/theme";
import { EXAM_COMBOS } from "../../lib/types";
import type { ExamInfo, SessionInfo } from "../../lib/types";

const REFRESH_MS = 10_000;

export default function Welcome() {
  const navigate = useNavigate();
  // remembered on this phone only
  const [me] = useState(() => read<{ name: string; standard: string; section: string }>("student"));
  const [name, setName] = useState(me?.name ?? "");
  const [standard, setStandard] = useState(me?.standard ?? "");
  const [section, setSection] = useState(me?.section ?? "");
  const [examKey, setExamKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<ExamInfo>(
    () => read<ExamInfo>("exam_info") ?? { available: false, combos: {}, valid_keys: [] }
  );
  const [resumable, setResumable] = useState<SessionInfo | null>(null);

  useEffect(() => {
    let shown = false;
    const refresh = () =>
      loadExamInfo()
        .then((latest) => {
          if (!shown) setError("");
          shown = true;
          setInfo(latest);
        })
        .catch((err) => {
          if (!shown) setError(err instanceof Error ? err.message : "Could not load the examinations.");
        });
    void refresh();
    // a paper published while students wait here appears by itself
    const timer = setInterval(() => document.visibilityState === "visible" && void refresh(), REFRESH_MS);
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
    return () => clearInterval(timer);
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
      write("student", { name: trimmed, standard, section });
      setSessionToken(session.token);
      navigate("/warning", { state: session });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not start the examination.");
      setBusy(false);
    }
  }

  const paper = info.combos[examKey];
  const subject = paper ? themeFor(paper.subject_code) : null;
  const theme = subject?.id ?? "home";

  return (
    <ThemedPage theme={theme} corners={false}>
      <LoginBanner
        theme={theme}
        icon={subject ? <subject.Icon size={28} aria-hidden /> : <GraduationCap size={30} aria-hidden />}
        title="Welcome to your exam"
      >
        {subject ? `${subject.name} · good luck!` : "Accountancy and Commerce · Online MCQ examination"}
      </LoginBanner>

      <main className="relative mx-auto -mt-14 w-full max-w-xl px-3 pb-10 sm:-mt-16 sm:px-4">
        <div className="card anim-rise border-0 p-5 shadow-xl sm:p-8">
          <div className="-mt-2 mb-3 flex justify-end">
            <BackgroundPicker category={theme === "com" ? "COM" : theme === "acc" ? "ACC" : undefined} tone="light" />
          </div>
          {resumable && (
            <div className="mb-5 flex items-center justify-between rounded-lg border border-theme/30 bg-theme-soft px-4 py-3">
              <div className="text-sm text-navy">
                You have an examination in progress as <b>{resumable.student_name}</b>.
              </div>
              <a href="/warning" className="-my-2 inline-flex min-h-[44px] shrink-0 items-center px-3 text-sm font-semibold text-theme underline">
                Resume
              </a>
            </div>
          )}

          <form onSubmit={startExam} noValidate>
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
              <div className="mt-3 anim-rise rounded-lg border-l-4 border-theme bg-theme-soft px-4 py-3 text-sm">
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
    </ThemedPage>
  );
}
