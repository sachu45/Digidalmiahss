import { api } from "../../lib/api";
import type { AdminExam } from "../../lib/types";

const KEY = "mcq_admin_exam";

/** All papers, and the one being worked on: the last one picked, else the
 *  newest that has questions. */
export async function loadPapers(select?: number): Promise<{ exams: AdminExam[]; current: AdminExam | null }> {
  const exams: AdminExam[] = await api("/admin/exams");
  if (select) sessionStorage.setItem(KEY, String(select));
  const id = Number(sessionStorage.getItem(KEY));
  const current = exams.find((e) => e.id === id) ?? exams.find((e) => e.question_count) ?? exams[0] ?? null;
  return { exams, current };
}

export default function PaperPicker({
  exams,
  current,
  onSelect,
}: {
  exams: AdminExam[];
  current: AdminExam | null;
  onSelect: (id: number) => void;
}) {
  if (!current || exams.length < 2) return null;
  return (
    <label className="mt-3 flex max-w-xl flex-col gap-1 text-xs font-medium text-navy sm:flex-row sm:items-center sm:gap-2">
      <span className="shrink-0">Paper</span>
      <select className="input" value={current.id} onChange={(e) => onSelect(Number(e.target.value))}>
        {exams.map((e) => (
          <option key={e.id} value={e.id}>
            {`#${e.id} · ${(e.class_subject || "no class").replace(/-/g, " ")} · ${e.language} · ${e.status} · ${e.question_count ?? 0} questions`}
          </option>
        ))}
      </select>
    </label>
  );
}
