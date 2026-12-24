import {
  AlertTriangle,
  Clock,
  Eye,
  KeyRound,
  Pencil,
  Plus,
  Rocket,
  Search,
  Shuffle,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import AdminLayout from "../../components/AdminLayout";
import Modal from "../../components/Modal";
import PaperPicker, { loadPapers } from "../../components/admin/PaperPicker";
import PaperUpload from "../../components/admin/PaperUpload";
import { api } from "../../lib/api";
import type { AdminQuestion, AdminExam } from "../../lib/types";

interface QuestionListData {
  exam: {
    id: number;
    title: string;
    status: string;
    class_subject: string;
    language: string;
    duration_minutes: number | null;
    shuffle_mode: string;
    question_count: number;
  };
  total: number;
  missing_keys: number;
  questions: AdminQuestion[];
}

interface EditableQuestion {
  id?: number;
  display_number: string;
  text: string;
  topic: string;
  marks: number;
  explanation: string;
  options: { label: string; text: string }[];
  correct_label: string;
}

const EMPTY_Q: EditableQuestion = {
  display_number: "",
  text: "",
  topic: "",
  marks: 1,
  explanation: "",
  options: [
    { label: "a", text: "" },
    { label: "b", text: "" },
    { label: "c", text: "" },
    { label: "d", text: "" },
  ],
  correct_label: "a",
};

export default function Questions() {
  const [exams, setExams] = useState<AdminExam[]>([]);
  const [exam, setExam] = useState<AdminExam | null>(null);
  const [data, setData] = useState<QuestionListData | null>(null);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editQ, setEditQ] = useState<EditableQuestion | null>(null);
  const [previewQ, setPreviewQ] = useState<AdminQuestion | null>(null);
  const [duration, setDuration] = useState("30");
  const [shuffleMode, setShuffleMode] = useState("both");

  async function load(q = query, select?: number) {
    const { exams: all, current } = await loadPapers(select);
    setExams(all);
    setExam(current);
    if (current) {
      const list = await api<QuestionListData>(`/admin/exam/${current.id}/questions?q=${encodeURIComponent(q)}`);
      setData(list);
      setShuffleMode(list.exam.shuffle_mode || "none");
      setDuration(current.duration_minutes ? String(current.duration_minutes) : "");
    } else {
      setData(null);
    }
  }

  function refresh(select?: number) {
    setQuery("");
    load("", select).catch((e) => setMessage({ kind: "err", text: e.message }));
  }

  useEffect(() => {
    load().catch((e) => setMessage({ kind: "err", text: e.message }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveMeta(patch: Record<string, unknown>) {
    if (!exam) return;
    setBusy(true);
    try {
      await api(`/admin/exam/${exam.id}/meta`, { method: "PUT", body: patch });
      setMessage({ kind: "ok", text: "Settings saved." });
      await load();
    } catch (e: unknown) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!exam) return;
    setBusy(true);
    try {
      const res = await api<{ warnings: string[]; missing_keys: number }>(`/admin/exam/${exam.id}/publish`, {
        method: "POST",
        body: {},
      });
      setMessage({
        kind: res.warnings.length ? "warn" : "ok",
        text: "Paper published — students selecting this class/subject + medium can start." +
          (res.warnings.length ? " " + res.warnings.join(" ") : ""),
      });
      await load();
    } catch (e: unknown) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function unpublish() {
    if (!exam) return;
    setBusy(true);
    try {
      await api(`/admin/exam/${exam.id}/unpublish`, { method: "POST", body: {} });
      setMessage({ kind: "ok", text: "Paper moved back to draft (students can no longer see it)." });
      await load();
    } catch (e: unknown) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function saveQuestion() {
    if (!editQ || !exam) return;
    const filled = editQ.options.filter((o) => o.text.trim());
    const body = {
      text: editQ.text,
      display_number: editQ.display_number || undefined,
      topic: editQ.topic,
      marks: Number(editQ.marks) || 1,
      explanation: editQ.explanation,
      options: filled,
      correct_label: editQ.correct_label,
    };
    setBusy(true);
    try {
      if (editQ.id) await api(`/admin/questions/${editQ.id}`, { method: "PUT", body });
      else await api(`/admin/exam/${exam.id}/questions`, { method: "POST", body });
      setMessage({ kind: "ok", text: `Question saved.` });
      setEditQ(null);
      await load();
    } catch (e: unknown) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function removeQuestion(q: AdminQuestion) {
    if (!window.confirm(`Delete question ${q.display_number}?`)) return;
    setBusy(true);
    try {
      await api(`/admin/questions/${q.id}`, { method: "DELETE" });
      await load();
    } catch (e: unknown) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  function editExisting(q: AdminQuestion) {
    setEditQ({
      id: q.id,
      display_number: q.display_number,
      text: q.text,
      topic: q.topic,
      marks: q.marks,
      explanation: q.explanation ?? "",
      options: q.options.map((o) => ({ label: o.label, text: o.text })),
      correct_label: q.options.find((o) => o.is_correct)?.label ?? "", // no key yet: the admin has to choose
    });
  }

  const published = exam?.status === "published";

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-navy">Question Upload Engine</h1>
          <p className="text-sm text-muted">
            {exam
              ? `${exam.class_subject?.replace(/-/g, " ")} · ${exam.language} — ${exam.title}`
              : "No paper uploaded yet."}
          </p>
        </div>
        {exam && (
          <div className="flex items-center gap-2">
            <span className={`badge ${published ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"}`}>
              {published ? "Published" : "Draft"}
            </span>
            {published ? (
              <button className="btn-secondary !px-3 !py-2" onClick={unpublish} disabled={busy}>
                Unpublish
              </button>
            ) : (
              <button className="btn-primary !px-3 !py-2" onClick={publish} disabled={busy}>
                <Rocket size={15} /> Publish
              </button>
            )}
          </div>
        )}
      </div>

      {message && (
        <div
          className={`mt-4 flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${
            message.kind === "ok"
              ? "border-green-200 bg-green-50 text-green-800"
              : message.kind === "warn"
                ? "border-amber-200 bg-amber-50 text-amber-800"
                : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span className="flex-1">{message.text}</span>
          <button className="underline" onClick={() => setMessage(null)}>
            Dismiss
          </button>
        </div>
      )}

      <PaperPicker exams={exams} current={exam} onSelect={refresh} />

      <PaperUpload onSaved={refresh}>
        <button type="button" className="btn-secondary min-h-[48px]" onClick={() => setEditQ({ ...EMPTY_Q })} disabled={!exam}>
          <Plus size={15} /> Add question manually
        </button>
      </PaperUpload>

      {/* student shuffle mode */}
      {exam && (
        <div className="card mt-4 p-4">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-navy">
            <Shuffle size={15} /> Student test shuffle (how students see this paper)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            The admin panel always keeps the paper exactly as uploaded. This only decides the
            presentation each student gets while taking the test — order and options are shuffled
            per student and stay stable for that student across refreshes.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div>
              <label className="label text-xs">Shuffle mode for students</label>
              <select className="select" value={shuffleMode} onChange={(e) => setShuffleMode(e.target.value)}>
                <option value="none">None — uploaded order as-is</option>
                <option value="questions">Shuffle questions only</option>
                <option value="options">Shuffle options only</option>
                <option value="both">Shuffle questions + options</option>
              </select>
            </div>
            <button
              className="btn-secondary !px-3 !py-2"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await api<{ shuffle_mode: string }>(
                    `/admin/exam/${exam.id}/shuffle`,
                    { method: "PUT", body: { mode: shuffleMode } }
                  );
                  setMessage({
                    kind: "ok",
                    text: `Student shuffle saved: ${res.shuffle_mode}. Admin panel keeps the uploaded order.`,
                  });
                  await load();
                } catch (e: any) {
                  setMessage({ kind: "err", text: e.message });
                } finally {
                  setBusy(false);
                }
              }}
            >
              Save shuffle mode
            </button>
            <span className="text-xs text-muted">
              {data?.exam.shuffle_mode ? `Current: ${data.exam.shuffle_mode}` : "Current: none"}
            </span>
          </div>
        </div>
      )}

      {/* Exam-level controls */}
      {exam && (
        <div className="card mt-4 p-4">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-navy">
            <Clock size={15} /> Timing &amp; paper settings
          </h2>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div>
              <label className="label text-xs">Timer for THIS paper (minutes)</label>
              <input
                className="input !w-40"
                type="number"
                min="1"
                max="600"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              />
            </div>
            <button
              className="btn-secondary !px-3 !py-2"
              onClick={() => saveMeta({ duration_minutes: Number(duration) || null })}
              disabled={busy}
            >
              Save timer
            </button>
            <span className="text-xs text-muted">
              {data?.exam.duration_minutes
                ? `Current: ${data.exam.duration_minutes} min`
                : "Currently using the platform default (Examination Config)."}
            </span>
          </div>
        </div>
      )}

      {/* Questions */}
      {data && (
        <div className="card mt-4 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                className="input pl-9"
                placeholder="Search question text or number…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && load(query)}
              />
            </div>
            <button className="btn-secondary !px-3 !py-2" onClick={() => load(query)}>
              Search
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="badge bg-blue-50 text-blue-700">Questions: {data.total}</span>
            {data.missing_keys > 0 && (
              <span className="badge bg-red-50 text-red-700">Missing answer key: {data.missing_keys}</span>
            )}
            <span className="badge bg-green-50 text-green-700">
              <KeyRound size={11} /> Correct answers marked automatically from the key
            </span>
          </div>

          <ul className="mt-4 divide-y divide-line border-t border-line text-sm">
            {data.questions.map((q) => {
              const correct = q.options.find((o) => o.is_correct);
              return (
                <li key={q.id} className="grid grid-cols-[2.75rem_1fr] gap-x-2 gap-y-2 py-3 sm:grid-cols-[3rem_1fr_auto_auto] sm:items-start sm:gap-x-4">
                  <span className="font-medium tabular-nums text-navy">{q.display_number}</span>
                  <div className="min-w-0 text-ink">
                    <span className="line-clamp-3 break-words">{q.text || <i className="text-red-700">No question text</i>}</span>
                    <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted">
                      {q.options.map((o) => (
                        <span key={o.id} className={o.is_correct ? "font-semibold text-green-700" : ""}>
                          ({o.label.toUpperCase()}) {o.text.slice(0, 30)}
                          {o.text.length > 30 ? "…" : ""}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="col-start-2 self-center sm:col-start-auto sm:self-start">
                    {correct ? (
                      <span className="badge bg-green-50 text-green-700">Key ({correct.label.toUpperCase()})</span>
                    ) : (
                      <span className="badge bg-red-50 text-red-700">Key missing</span>
                    )}
                  </span>
                  <div className="col-start-2 -mt-1 flex sm:col-start-auto sm:-mt-2">
                    <button className="flex h-11 w-11 items-center justify-center rounded-md text-muted hover:bg-slate-100" aria-label={`Preview question ${q.display_number}`} title="Preview" onClick={() => setPreviewQ(q)}>
                      <Eye size={17} />
                    </button>
                    <button className="flex h-11 w-11 items-center justify-center rounded-md text-muted hover:bg-slate-100" aria-label={`Edit question ${q.display_number}`} title="Edit" onClick={() => editExisting(q)}>
                      <Pencil size={17} />
                    </button>
                    <button className="flex h-11 w-11 items-center justify-center rounded-md text-red-600 hover:bg-red-50" aria-label={`Delete question ${q.display_number}`} title="Delete" onClick={() => removeQuestion(q)}>
                      <Trash2 size={17} />
                    </button>
                  </div>
                </li>
              );
            })}
            {data.questions.length === 0 && <li className="py-6 text-center text-xs text-muted">No questions found.</li>}
          </ul>
        </div>
      )}

      {/* Edit modal */}
      <Modal
        open={editQ !== null}
        title={editQ?.id ? `Edit question ${editQ.display_number}` : "Add new question"}
        onClose={() => setEditQ(null)}
        width="max-w-2xl"
      >
        {editQ && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="label text-xs">Question number</label>
                <input
                  className="input"
                  value={editQ.display_number}
                  onChange={(e) => setEditQ({ ...editQ, display_number: e.target.value })}
                  placeholder="auto"
                />
              </div>
              <div>
                <label className="label text-xs">Marks</label>
                <input
                  className="input"
                  type="number"
                  step="0.5"
                  min="0.25"
                  value={editQ.marks}
                  onChange={(e) => setEditQ({ ...editQ, marks: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="label text-xs">Topic (report insights)</label>
                <input
                  className="input"
                  value={editQ.topic}
                  onChange={(e) => setEditQ({ ...editQ, topic: e.target.value })}
                />
              </div>
            </div>
            <div>
              <label className="label text-xs">Question text (English or Tamil)</label>
              <textarea
                className="input min-h-20"
                value={editQ.text}
                onChange={(e) => setEditQ({ ...editQ, text: e.target.value })}
              />
            </div>
            <div>
              <label className="label text-xs">Options — select the radio for the correct answer</label>
              <div className="space-y-2">
                {editQ.options.map((o, i) => (
                  <div key={o.label} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="correct_label"
                      checked={editQ.correct_label === o.label}
                      onChange={() => setEditQ({ ...editQ, correct_label: o.label })}
                      className="h-4 w-4 accent-blue-600"
                    />
                    <span className="w-5 text-sm font-semibold text-navy">{o.label.toUpperCase()}</span>
                    <input
                      className="input flex-1"
                      value={o.text}
                      onChange={(e) => {
                        const options = [...editQ.options];
                        options[i] = { ...o, text: e.target.value };
                        setEditQ({ ...editQ, options });
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
            <div>
              <label className="label text-xs">Explanation (optional, shown after answering)</label>
              <textarea
                className="input min-h-16"
                value={editQ.explanation}
                onChange={(e) => setEditQ({ ...editQ, explanation: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn-secondary" onClick={() => setEditQ(null)} disabled={busy}>
                Cancel
              </button>
              <button className="btn-primary" onClick={saveQuestion} disabled={busy || !editQ.text.trim() || !editQ.correct_label}>
                Save question
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Preview modal */}
      <Modal open={previewQ !== null} title={`Preview question ${previewQ?.display_number ?? ""}`} onClose={() => setPreviewQ(null)}>
        {previewQ && (
          <div>
            <p className="whitespace-pre-line text-sm leading-relaxed text-navy">{previewQ.text}</p>
            <div className="mt-4 space-y-2">
              {previewQ.options.map((o) => (
                <div
                  key={o.id}
                  className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm ${
                    o.is_correct ? "border-green-300 bg-green-50" : "border-line"
                  }`}
                >
                  <span className="font-semibold text-navy">{o.label.toUpperCase()}</span>
                  <span className="flex-1 text-ink">{o.text}</span>
                  {o.is_correct && <span className="badge bg-green-100 text-green-700">correct</span>}
                </div>
              ))}
            </div>
            {previewQ.explanation && (
              <p className="mt-3 whitespace-pre-line text-sm text-ink">
                <b>Explanation:</b> {previewQ.explanation}
              </p>
            )}
            <div className="mt-3 flex gap-2">
              <span className="badge bg-slate-100 text-muted">{previewQ.marks} marks</span>
              {previewQ.topic && <span className="badge bg-slate-100 text-muted">{previewQ.topic}</span>}
            </div>
          </div>
        )}
      </Modal>
    </AdminLayout>
  );
}