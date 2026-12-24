import { FileUp, RotateCcw, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError, uploadFile } from "../../lib/api";
import type { UploadResult } from "../../lib/types";
import UploadReport from "./UploadReport";

const CLASS_OPTIONS = [
  { value: "11th-commerce", label: "11th Commerce" },
  { value: "12th-commerce", label: "12th Commerce" },
  { value: "11th-accountancy", label: "11th Accountancy" },
  { value: "12th-accountancy", label: "12th Accountancy" },
];

const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

type Phase = { name: "idle" } | { name: "sending"; percent: number } | { name: "saving" };

export default function PaperUpload({ onSaved, children }: { onSaved: (examId?: number) => void; children?: ReactNode }) {
  const [limits, setLimits] = useState({ max_mb: 4, paper_types: [".xlsx", ".csv", ".docx", ".pdf", ".txt"] });
  const [file, setFile] = useState<File | null>(null);
  const [classSubject, setClassSubject] = useState("12th-accountancy");
  const [language, setLanguage] = useState("english");
  const [duration, setDuration] = useState("30");
  const [replace, setReplace] = useState(false);
  const [shuffle, setShuffle] = useState("both");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [phase, setPhase] = useState<Phase>({ name: "idle" });
  const [error, setError] = useState("");
  const [result, setResult] = useState<UploadResult | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api("/admin/upload/limits").then(setLimits).catch(() => {});
  }, []);

  // pictures need the optional AI engine, so they are not advertised
  const types = limits.paper_types.filter((t) => ![".png", ".jpg", ".jpeg"].includes(t));

  function choose(next: File | null) {
    setResult(null);
    setError("");
    if (!next) return;
    const ext = next.name.slice(next.name.lastIndexOf(".")).toLowerCase();
    if (!limits.paper_types.includes(ext)) {
      setFile(null);
      setError(`“${next.name}” cannot be read. Use ${types.join(", ")}.${ext === ".doc" || ext === ".xls" ? " Save the old Office file in the new format first." : ""}`);
    } else if (next.size > limits.max_mb * 1024 * 1024) {
      setFile(null);
      setError(`“${next.name}” is ${size(next.size)}. The limit is ${limits.max_mb} MB; removing or compressing pictures usually helps.`);
    } else setFile(next);
  }

  async function upload() {
    if (!file) return setError("Choose a question paper file first.");
    setError("");
    setResult(null);
    setPhase({ name: "sending", percent: 0 });
    const query = new URLSearchParams({
      class_subject: classSubject,
      language,
      replace: String(replace),
      shuffle,
      skip_duplicates: String(skipDuplicates),
      ...(Number(duration) > 0 ? { duration_minutes: String(Math.round(Number(duration))) } : {}),
    });
    try {
      const res = await uploadFile<UploadResult>("/admin/upload/paper", file, `?${query}`, (f) =>
        setPhase(f < 1 ? { name: "sending", percent: Math.round(f * 100) } : { name: "saving" })
      );
      setResult(res);
      setFile(null);
      setReplace(false);
      if (input.current) input.current.value = "";
      onSaved(res.exam_id);
    } catch (e) {
      const lost = e instanceof ApiError && e.status === 0;
      setError(
        lost
          ? "The connection was lost before the server confirmed the upload. Papers are saved completely or not at all — check the paper list below before trying again."
          : e instanceof Error
            ? e.message
            : String(e)
      );
      if (lost) onSaved();
    } finally {
      setPhase({ name: "idle" });
    }
  }

  const busy = phase.name !== "idle";
  return (
    <div className="card mt-5 p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-navy">
        <Upload size={15} aria-hidden /> Upload question paper
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        <b>Excel / CSV</b>: one question per row with the headings Question, Option A, Option B, Option C, Option D, Answer and, if
        you like, Explanation. <b>Word / PDF / TXT</b>: number the questions (1. or Q1.) and label the options (a), A., 1) or (அ). An
        answer key at the end, or “Answer: b” under a question, is matched automatically.
      </p>
      <fieldset disabled={busy} className="min-w-0">
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label text-xs" htmlFor="up-class">
              Class &amp; subject
            </label>
            <select id="up-class" className="input" value={classSubject} onChange={(e) => setClassSubject(e.target.value)}>
              {CLASS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label text-xs" htmlFor="up-lang">
              Medium
            </label>
            <select id="up-lang" className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="english">English</option>
              <option value="tamil">Tamil (தமிழ்)</option>
            </select>
          </div>
          <div>
            <label className="label text-xs" htmlFor="up-minutes">
              Timer in minutes (empty: default)
            </label>
            <input id="up-minutes" className="input" type="number" inputMode="numeric" min="1" max="600" value={duration} onChange={(e) => setDuration(e.target.value)} />
          </div>
        </div>

        <label className="mt-3 flex min-h-[64px] cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-slate-300 px-4 py-3 focus-within:border-blue-600 hover:bg-slate-50">
          <FileUp size={24} className="shrink-0 text-blue-600" aria-hidden />
          <span className="min-w-0 text-sm">
            <b className="block break-all text-navy">{file ? file.name : "Choose file"}</b>
            <span className="text-xs text-muted">
              {file ? size(file.size) : `${types.map((t) => t.slice(1).toUpperCase()).join(", ")} · up to ${limits.max_mb} MB`}
            </span>
          </span>
          <input ref={input} type="file" accept={types.join(",")} className="sr-only" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
        </label>

        <div className="mt-2 grid text-sm text-ink sm:grid-cols-3 sm:gap-x-4">
          <label className="flex min-h-[44px] items-center gap-2.5">
            <input type="checkbox" className="h-5 w-5" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Replace existing draft
          </label>
          <label className="flex min-h-[44px] items-center gap-2.5">
            <input type="checkbox" className="h-5 w-5" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} />
            Skip exact duplicates
          </label>
          <label className="flex min-h-[44px] items-center gap-2.5">
            Shuffle
            <select className="select min-w-0 flex-1" value={shuffle} onChange={(e) => setShuffle(e.target.value)}>
              <option value="both">Questions + options</option>
              <option value="questions">Questions only</option>
              <option value="options">Options only</option>
              <option value="">Off</option>
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <button className="btn-primary min-h-[48px] sm:min-w-[180px]" onClick={upload} disabled={busy || !file}>
            {error && file ? <RotateCcw size={16} aria-hidden /> : <Upload size={16} aria-hidden />}
            {phase.name === "sending" ? "Uploading…" : phase.name === "saving" ? "Saving…" : error && file ? "Try again" : "Upload paper"}
          </button>
          {children}
        </div>
      </fieldset>

      {busy && (
        <div className="mt-4" role="status">
          <p className="text-sm font-medium text-navy">
            {phase.name === "sending"
              ? `Uploading file… ${phase.percent}%`
              : "Reading the questions, saving them and checking every one in the database…"}
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-2 rounded-full bg-blue-600 transition-[width] ${phase.name === "saving" ? "animate-pulse" : ""}`}
              style={{ width: phase.name === "sending" ? `${phase.percent}%` : "100%" }}
            />
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {result && <UploadReport result={result} />}
    </div>
  );
}
