import { KeyRound, Upload, AlertTriangle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import PaperPicker, { loadPapers } from "../../components/admin/PaperPicker";
import AdminLayout from "../../components/AdminLayout";
import { api, uploadFile } from "../../lib/api";
import type { AdminExam, KeyEntry } from "../../lib/types";

interface KeyData {
  exam: { id: number; title: string; status: string };
  entries: KeyEntry[];
  questions: {
    id: number;
    display_number: string;
    text: string;
    correct_label: string | null;
    labels: string[];
  }[];
  missing_keys: number;
}

export default function AnswerKey() {
  const [data, setData] = useState<KeyData | null>(null);
  const [exams, setExams] = useState<AdminExam[]>([]);
  const [exam, setExam] = useState<AdminExam | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [manualNum, setManualNum] = useState("");
  const [manualLabel, setManualLabel] = useState("a");
  const fileRef = useRef<HTMLInputElement>(null);

  async function load(select?: number) {
    const { exams: all, current } = await loadPapers(select);
    setExams(all);
    setExam(current);
    if (current) setData(await api(`/admin/exam/${current.id}/answer-key`));
    else setData(null);
  }

  useEffect(() => {
    load().catch((e) => setMessage({ kind: "err", text: e.message }));
  }, []);

  async function uploadKey() {
    if (!exam) return;
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setMessage({ kind: "err", text: "Choose an answer-key file (PDF, DOCX, TXT, CSV)." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await uploadFile<{ entries: number; matched: number; unmatched: number; unmatched_numbers: string[] }>(
        `/admin/upload/answer-key/${exam.id}`,
        file
      );
      setMessage({
        kind: res.unmatched ? "warn" : "ok",
        text: `Imported ${res.entries} key entries — ${res.matched} matched, ${res.unmatched} unmatched.${
          res.unmatched_numbers.length ? ` Unmatched numbers: ${res.unmatched_numbers.slice(0, 15).join(", ")}` : ""
        }`,
      });
      await load();
    } catch (e: any) {
      setMessage({ kind: "err", text: e.message });
    } finally {
      setBusy(false);
    }
  }

  async function applyManualKeys(entries: { question_number: string; answer_label: string }[]) {
    if (!exam) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ entries: number; matched: number; unmatched: number; unmatched_numbers: string[] }>(
        `/admin/exam/${exam.id}/answer-key`,
        { method: "POST", body: { entries } }
      );
      setMessage({
        kind: res.unmatched ? "warn" : "ok",
        text: `Key re-applied — ${res.matched} matched, ${res.unmatched} unmatched.`,
      });
      await load();
    } catch (e: any) {
      setMessage({ kind: "err", text: e.message });
    } finally {
      setBusy(false);
    }
  }

  async function addManualEntry() {
    if (!manualNum.trim()) return;
    const existing = (data?.entries ?? []).map((e) => ({
      question_number: e.question_number,
      answer_label: e.answer_label,
    }));
    const filtered = existing.filter((e) => e.question_number !== manualNum.trim());
    await applyManualKeys([...filtered, { question_number: manualNum.trim(), answer_label: manualLabel }]);
  }

  async function setQuestionKey(questionId: number, label: string) {
    setBusy(true);
    try {
      await api(`/admin/questions/${questionId}/key`, { method: "POST", body: { answer_label: label } });
      await load();
    } catch (e: any) {
      setMessage({ kind: "err", text: e.message });
    } finally {
      setBusy(false);
    }
  }

  if (!exam)
    return (
      <AdminLayout>
        <p className="text-sm text-muted">Upload a question paper first (Questions page).</p>
      </AdminLayout>
    );
  if (!data)
    return (
      <AdminLayout>
        <p className="text-sm text-muted">Loading…</p>
      </AdminLayout>
    );

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-navy">Answer Key Management</h1>
          <p className="text-sm text-muted">{exam.title}</p>
        </div>
        {data.missing_keys > 0 && (
          <span className="badge bg-red-50 text-red-700">
            <AlertTriangle size={12} /> {data.missing_keys} question(s) without a matched key
          </span>
        )}
      </div>
      <PaperPicker exams={exams} current={exam} onSelect={(id) => load(id).catch((e) => setMessage({ kind: "err", text: e.message }))} />

      {message && (
        <div
          className={`mt-4 rounded-lg border px-4 py-3 text-sm ${
            message.kind === "ok"
              ? "border-green-200 bg-green-50 text-green-800"
              : message.kind === "warn"
                ? "border-amber-200 bg-amber-50 text-amber-800"
                : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="card mt-5 p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-navy">
          <KeyRound size={15} /> Upload answer key file
        </h2>
        <p className="mt-1 text-xs text-muted">
          Accepted formats: lines like <code className="rounded bg-slate-100 px-1">1. (b)</code>,{" "}
          <code className="rounded bg-slate-100 px-1">1 - c</code>, or compact{" "}
          <code className="rounded bg-slate-100 px-1">1 b 2 d 3 a</code>. Importing replaces the existing key.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.csv"
            className="text-sm text-ink file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-theme file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:brightness-110"
          />
          <button className="btn-primary" onClick={uploadKey} disabled={busy}>
            <Upload size={15} /> Import key
          </button>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-3">
          <div>
            <label className="label text-xs">Question number</label>
            <input className="input !w-32" value={manualNum} onChange={(e) => setManualNum(e.target.value)} placeholder="e.g. 7" />
          </div>
          <div>
            <label className="label text-xs">Answer</label>
            <select className="select" value={manualLabel} onChange={(e) => setManualLabel(e.target.value)}>
              {["a", "b", "c", "d"].map((l) => (
                <option key={l} value={l}>
                  {l.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
          <button
            className="btn-secondary"
            disabled={busy || !manualNum.trim()}
            onClick={addManualEntry}
          >
            Add / update this entry (keeps existing key)
          </button>
          <button
            className="btn-danger"
            disabled={busy}
            onClick={() => {
              if (!window.confirm("Clear the entire answer key? Every question will lose its key match on the entry level (per-question overrides above are unaffected).")) return;
              applyManualKeys([]);
            }}
          >
            Clear all entries
          </button>
        </div>
      </div>

      {/* per-question quick fix table */}
      <div className="card mt-5 p-4">
        <h2 className="text-sm font-semibold text-navy">Questions — set correct option directly</h2>
        <p className="mt-1 text-xs text-muted">
          For any question whose key did not match, choose the correct option manually. This is the
          authoritative source used for scoring.
        </p>
        <div className="mt-3 max-h-96 overflow-y-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <th className="pb-2 font-medium">Q#</th>
                <th className="pb-2 font-medium">Question</th>
                <th className="pb-2 font-medium">Correct option</th>
              </tr>
            </thead>
            <tbody>
              {data.questions.map((q) => (
                <tr key={q.id} className={`border-b border-line/60 last:border-0 ${!q.correct_label ? "bg-red-50/40" : ""}`}>
                  <td className="py-2 pr-2 font-medium tabular-nums text-navy">{q.display_number}</td>
                  <td className="py-2 pr-3 text-ink">{q.text.length > 90 ? q.text.slice(0, 90) + "…" : q.text}</td>
                  <td className="py-2">
                    {q.correct_label && <span className="mr-2 text-xs font-semibold text-green-700">({q.correct_label.toUpperCase()})</span>}
                    <select
                      className="select !py-1.5 text-xs"
                      value={q.correct_label ?? ""}
                      onChange={(e) => setQuestionKey(q.id, e.target.value)}
                    >
                      <option value="">— set —</option>
                      {q.labels.map((l) => (
                        <option key={l} value={l}>
                          {l.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* imported key entries */}
      <div className="card mt-5 p-4">
        <h2 className="text-sm font-semibold text-navy">Imported key entries ({data.entries.length})</h2>
        <div className="mt-3 max-h-72 overflow-y-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <th className="pb-2 font-medium">Q#</th>
                <th className="pb-2 font-medium">Answer</th>
                <th className="pb-2 font-medium">Source</th>
                <th className="pb-2 font-medium">Matched question</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((e) => (
                <tr key={e.id} className="border-b border-line/60 last:border-0">
                  <td className="py-2 pr-2 tabular-nums text-navy">{e.question_number}</td>
                  <td className="py-2 pr-2 font-semibold uppercase text-green-700">{e.answer_label}</td>
                  <td className="py-2 pr-2 text-xs text-muted">{e.source}</td>
                  <td className="py-2 text-xs text-ink">{e.matched_question ?? <span className="text-red-600">Not matched</span>}</td>
                </tr>
              ))}
              {data.entries.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-xs text-muted">
                    No key imported yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AdminLayout>
  );
}
