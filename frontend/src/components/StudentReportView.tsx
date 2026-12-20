import { Target, TrendingDown, TrendingUp } from "lucide-react";
import type { ReactNode } from "react";
import { formatDateTime, formatDuration } from "../lib/api";
import type { FullReport } from "../lib/types";

const RESULT_STYLES: Record<string, { text: string; label: string }> = {
  correct: { text: "text-green-700", label: "Correct" },
  incorrect: { text: "text-red-700", label: "Incorrect" },
  unanswered: { text: "text-amber-700", label: "Unanswered" },
  key_missing: { text: "text-amber-700", label: "No key" },
};

export default function StudentReportView({ report }: { report: FullReport }) {
  return (
    <div>
      {/* Student information */}
      <div className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
        <InfoRow label="Student name" value={report.student_name} />
        <InfoRow label="Examination ID" value={`EXM-${String(report.exam_id).padStart(5, "0")}`} />
        <InfoRow label="Examination date" value={formatDateTime(report.exam_date)} />
        <InfoRow label="Class / Subject" value={`${report.class_subject.replace(/-/g, " ")} (${report.language})`} />
      </div>

      {/* Performance summary */}
      <h3 className="mt-5 text-xs font-semibold uppercase tracking-wide text-muted">Performance summary</h3>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Total questions", value: report.total_questions },
          { label: "Correct", value: report.correct, cls: "text-green-600" },
          { label: "Incorrect", value: report.incorrect, cls: "text-red-600" },
          { label: "Unanswered", value: report.unanswered + report.key_missing, cls: "text-amber-600" },
          { label: "Total marks", value: report.total_marks },
          { label: "Marks obtained", value: report.marks_obtained, cls: "text-blue-600" },
          { label: "Percentage", value: `${report.percentage}%`, cls: "text-blue-600" },
          { label: "Time taken", value: formatDuration(report.duration_seconds) },
        ].map((s) => (
          <div key={s.label} className="rounded-lg border border-line p-2.5 text-center">
            <div className={`text-base font-bold text-navy ${s.cls ?? ""}`}>{s.value}</div>
            <div className="mt-0.5 text-[11px] text-muted">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Insights */}
      <h3 className="mt-5 text-xs font-semibold uppercase tracking-wide text-muted">Performance insights</h3>
      <div className="mt-2 rounded-xl border border-line p-4">
        <div className="flex flex-wrap gap-2">
          <span className="badge bg-blue-50 text-blue-700">Overall: {report.performance_level}</span>
          <span className="badge bg-slate-100 text-muted">Score: {report.percentage}%</span>
          <span className="badge bg-slate-100 text-muted">Accuracy: {report.accuracy}%</span>
          {report.submitted_at && (
            <span className="badge bg-slate-100 text-muted">Submitted: {formatDateTime(report.submitted_at)}</span>
          )}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <InsightList
            icon={<TrendingUp size={14} className="text-green-600" />}
            title="Areas performed well"
            items={report.strong_topics}
          />
          <InsightList
            icon={<TrendingDown size={14} className="text-red-500" />}
            title="Topics requiring improvement"
            items={report.weak_topics}
          />
        </div>
        <p className="mt-3 flex items-start gap-2 rounded-lg bg-slate-50 p-2.5 text-[11px] leading-relaxed text-muted">
          <Target size={13} className="mt-0.5 shrink-0 text-blue-600" />
          Scores are computed deterministically against the official answer key; accuracy is measured
          over attempted questions.
        </p>
      </div>

      {/* Question analysis */}
      <h3 className="mt-5 text-xs font-semibold uppercase tracking-wide text-muted">Question analysis</h3>
      <div className="mt-2 max-h-80 overflow-y-auto rounded-xl border border-line">
        <table className="w-full min-w-[620px] text-left text-xs">
          <thead className="sticky top-0 bg-slate-50">
            <tr className="border-b border-line text-[10px] uppercase tracking-wide text-muted">
              <th className="px-3 py-2 font-medium">Q#</th>
              <th className="px-3 py-2 font-medium">Question</th>
              <th className="px-3 py-2 font-medium">Your answer</th>
              <th className="px-3 py-2 font-medium">Correct</th>
              <th className="px-3 py-2 font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {report.question_analysis.map((row, i) => {
              const style = RESULT_STYLES[row.result] ?? { text: "", label: row.result };
              return (
                <tr key={row.question_id} className={i % 2 ? "bg-slate-50/50" : "bg-white"}>
                  <td className="px-3 py-2 align-top font-medium tabular-nums text-navy">{row.display_number}</td>
                  <td className="px-3 py-2 align-top text-ink">{row.question.slice(0, 120)}</td>
                  <td className="px-3 py-2 align-top text-ink">
                    {row.student_text ? `(${row.student_label?.toUpperCase()}) ${row.student_text.slice(0, 40)}` : "—"}
                  </td>
                  <td className="px-3 py-2 align-top text-ink">
                    {row.correct_text ? `(${row.correct_label?.toUpperCase()}) ${row.correct_text.slice(0, 40)}` : "—"}
                  </td>
                  <td className={`px-3 py-2 align-top font-medium ${style.text}`}>{style.label}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[11px] text-muted">{label}</span>
      <span className="text-sm font-medium text-navy">{value || "—"}</span>
    </div>
  );
}

function InsightList({
  icon,
  title,
  items,
}: {
  icon: ReactNode;
  title: string;
  items: { topic: string; correct: number; total: number; accuracy: number }[];
}) {
  return (
    <div className="rounded-lg border border-line p-3">
      <h4 className="flex items-center gap-2 text-xs font-medium text-navy">
        {icon}
        {title}
      </h4>
      {items.length === 0 ? (
        <p className="mt-1.5 text-[11px] text-muted">—</p>
      ) : (
        <ul className="mt-1.5 space-y-1 text-[11px] text-ink">
          {items.map((t) => (
            <li key={t.topic} className="flex justify-between gap-2">
              <span>{t.topic}</span>
              <span className="tabular-nums text-muted">
                {t.correct}/{t.total} ({t.accuracy}%)
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

