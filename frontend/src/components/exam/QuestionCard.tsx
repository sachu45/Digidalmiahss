import { CheckCircle2, CloudOff, Flag, Info, Lock, XCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ThemeId } from "../../lib/theme";
import type { ExamQuestion } from "../../lib/types";
import AnswerBurst from "./AnswerBurst";

export interface Feedback {
  correct_option_id: number | null;
  explanation?: string;
}

interface Props {
  question: ExamQuestion;
  number: number;
  total: number;
  lang: string;
  selected: number | null;
  marked: boolean;
  /** Present once the server has checked the answer. */
  feedback?: Feedback;
  offline: boolean;
  theme: ThemeId;
  /** The verdict has just arrived: play the animation. Never on a revisit. */
  fresh: boolean;
  onPick: (optionId: number) => void;
  onToggleMark: () => void;
}

export default function QuestionCard(p: Props) {
  const { question: q, selected, feedback } = p;
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    // announce the new question to screen readers; not on page load
    if (first.current) first.current = false;
    else heading.current?.focus({ preventScroll: true });
  }, [q.id]);

  const answered = selected !== null;
  const correct = q.options.find((o) => o.id === feedback?.correct_option_id);
  const right = correct?.id === selected;
  const paperNumber = q.display_number && q.display_number !== String(p.number) ? q.display_number : "";

  return (
    <section key={q.id} className="anim-fade rounded-2xl border border-slate-200 bg-white shadow-card" aria-label={`Question ${p.number} of ${p.total}`}>
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 py-1.5 pl-4 pr-1.5 sm:pl-6 sm:pr-3">
        <h2 ref={heading} tabIndex={-1} className="flex flex-wrap items-baseline gap-x-2 outline-none">
          <span className="text-base font-bold text-theme-deep">Question {p.number}</span>
          <span className="text-xs text-muted">
            {q.marks} {q.marks === 1 ? "mark" : "marks"}
            {paperNumber && ` · No. ${paperNumber} in paper`}
            {q.topic && ` · ${q.topic}`}
          </span>
        </h2>
        <button
          onClick={p.onToggleMark}
          aria-pressed={p.marked}
          className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium ${
            p.marked ? "bg-theme-mark/15 text-navy" : "text-ink hover:bg-slate-100"
          }`}
        >
          <Flag size={17} className={p.marked ? "text-theme-mark" : ""} fill={p.marked ? "currentColor" : "none"} aria-hidden />
          {p.marked ? "Marked" : "Mark"}
          <span className="sr-only"> for review</span>
        </button>
      </div>

      <div className="p-4 sm:p-6" lang={p.lang}>
        <p className="whitespace-pre-line break-words text-[17px] leading-relaxed text-slate-900 sm:text-lg sm:leading-relaxed">{q.text}</p>

        <div className="mt-4 space-y-3" role="group" aria-label="Options">
          {q.options.map((o) => {
            const isSelected = o.id === selected;
            const isCorrect = o.id === correct?.id;
            const look = isCorrect
              ? "border-green-600 bg-green-50"
              : isSelected && correct
                ? "border-red-500 bg-red-50"
                : isSelected
                  ? "border-theme bg-theme-soft"
                  : answered
                    ? "border-slate-200 bg-white"
                    : "border-slate-300 bg-white hover:border-theme hover:bg-theme-soft active:bg-theme-soft";
            const badge = isCorrect
              ? "border-green-700 bg-green-700 text-white"
              : isSelected && correct
                ? "border-red-600 bg-red-600 text-white"
                : isSelected
                  ? "border-theme bg-theme text-white"
                  : "border-slate-400 text-ink";
            return (
              <button
                key={o.id}
                onClick={() => p.onPick(o.id)}
                aria-pressed={isSelected}
                aria-disabled={answered && !isSelected}
                className={`${
                  !p.fresh ? "" : isCorrect ? (right ? "anim-right" : "anim-reveal") : isSelected && correct ? "anim-wrong" : ""
                } relative flex min-h-[52px] w-full items-center gap-3 rounded-xl border-2 px-3 py-3 text-left text-base leading-normal text-slate-900 sm:px-4 ${look}`}
              >
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold ${badge}`}>
                  {o.label.toUpperCase()}
                </span>
                {p.fresh && right && isSelected && <AnswerBurst theme={p.theme} marks={q.marks} />}
                <span className="min-w-0 flex-1 break-words">{o.text}</span>
                {isCorrect && <CheckCircle2 size={22} className={`shrink-0 text-green-700 ${p.fresh ? "anim-pop" : ""}`} aria-label="Correct answer" />}
                {isSelected && correct && !right && <XCircle size={22} className={`shrink-0 text-red-600 ${p.fresh ? "anim-pop" : ""}`} aria-label="Wrong" />}
              </button>
            );
          })}
        </div>

        <div aria-live="polite" lang="en">
          {answered && (
            <div
              key={correct ? "verdict" : "waiting"}
              className={`mt-4 rounded-xl px-4 py-3 text-[15px] ${p.fresh ? "anim-rise" : ""} ${
                !correct ? "bg-slate-100 text-slate-800" : right ? "bg-green-50 text-green-900" : "bg-red-50 text-red-900"
              }`}
            >
              <div className="flex items-start gap-2 font-semibold">
                {correct ? (
                  right ? <CheckCircle2 size={19} className="mt-0.5 shrink-0" /> : <XCircle size={19} className="mt-0.5 shrink-0" />
                ) : p.offline ? (
                  <CloudOff size={19} className="mt-0.5 shrink-0" />
                ) : (
                  <Info size={19} className="mt-0.5 shrink-0" />
                )}
                <span className="min-w-0 break-words">
                  {correct
                    ? right
                      ? "Correct answer!"
                      : `Incorrect. The correct answer is (${correct.label.toUpperCase()}) ${correct.text}`
                    : feedback
                      ? "Answer saved."
                      : p.offline
                        ? "Kept on this phone. It will be sent and checked when you are back online."
                        : "Checking…"}
                </span>
              </div>
              {feedback?.explanation && (
                <p className="mt-2 whitespace-pre-line break-words text-slate-800">
                  <b>Explanation:</b> <span lang={p.lang}>{feedback.explanation}</span>
                </p>
              )}
              <p className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-600">
                <Lock size={13} aria-hidden /> Your first choice is final.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
