import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import type { UploadResult } from "../../lib/types";

const PREVIEW = 8;

/** What really happened to the file. "Verified" counts questions the server
 *  read back from the database and compared with the uploaded file. */
export default function UploadReport({ result }: { result: UploadResult }) {
  const [all, setAll] = useState(false);
  const { report, warnings, answer_key: key } = result;
  const issues = [...report.issues].sort((a, b) => Number(b.blocking) - Number(a.blocking));
  const clean = !report.needs_attention.length;
  const facts: [string, number, string][] = [
    ["Found in file", report.found, ""],
    ["Saved and verified", report.verified, "text-green-700"],
    ["With correct answer", report.with_answer, ""],
    ["Need attention", report.needs_attention.length, clean ? "" : "text-amber-700"],
    ["Duplicates skipped", report.skipped_duplicates, report.skipped_duplicates ? "text-amber-700" : ""],
  ];
  return (
    <section aria-label="Upload report" className="mt-4 rounded-xl border border-line bg-slate-50 p-4">
      <h3 className="flex items-start gap-2 text-sm font-semibold text-navy">
        {clean ? (
          <CheckCircle2 size={18} className="shrink-0 text-green-700" aria-hidden />
        ) : (
          <AlertTriangle size={18} className="shrink-0 text-amber-600" aria-hidden />
        )}
        <span className="min-w-0 break-words">
          {report.verified} questions saved from “{result.title}”
        </span>
      </h3>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {facts.map(([label, value, cls]) => (
          <div key={label} className="flex flex-col-reverse rounded-lg border border-line bg-white px-3 py-2">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className={`text-xl font-bold tabular-nums text-navy ${cls}`}>{value}</dd>
          </div>
        ))}
      </dl>
      {!!key.unmatched_numbers?.length && (
        <p className="mt-3 text-sm text-amber-800">
          The answer key also lists {key.unmatched_numbers.slice(0, 15).join(", ")}, which could not be linked to a question.
        </p>
      )}
      {issues.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white text-sm">
          {(all ? issues : issues.slice(0, PREVIEW)).map((issue, i) => (
            <li key={i} className="flex gap-2 px-3 py-2">
              <span className={`w-16 shrink-0 font-semibold ${issue.blocking ? "text-red-700" : "text-muted"}`}>
                {issue.number ? `Q ${issue.number}` : "Paper"}
              </span>
              <span className="min-w-0 break-words text-ink">{issue.message}</span>
            </li>
          ))}
        </ul>
      )}
      {issues.length > PREVIEW && (
        <button className="mt-1 min-h-[44px] text-sm font-medium text-blue-700 underline" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${issues.length} notes`}
        </button>
      )}
      {warnings.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted">
          {warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
