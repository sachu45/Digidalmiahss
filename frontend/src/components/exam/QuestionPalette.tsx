import { Flag } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";

type Filter = "all" | "left" | "marked";

interface CellProps {
  id: number;
  number: number;
  answered: boolean;
  marked: boolean;
  current: boolean;
  onSelect: (index: number) => void;
}

const Cell = memo(function Cell({ number, answered, marked, current, onSelect }: CellProps) {
  return (
    <button
      onClick={() => onSelect(number - 1)}
      aria-current={current ? "step" : undefined}
      aria-label={`Question ${number}, ${answered ? "answered" : "not answered"}${marked ? ", marked for review" : ""}`}
      className={`relative flex h-11 items-center justify-center rounded-lg border-2 text-sm font-semibold tabular-nums ${
        answered ? "border-theme bg-theme text-white" : marked ? "border-theme-mark bg-white text-navy" : "border-slate-300 bg-white text-navy"
      } ${current ? "ring-[3px] ring-theme-deep ring-offset-2" : ""}`}
    >
      {number}
      {marked && (
        <span className="absolute -right-1 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-theme-mark bg-white text-theme-mark">
          <Flag size={11} fill="currentColor" aria-hidden />
        </span>
      )}
    </button>
  );
});

interface Props {
  ids: number[];
  isAnswered: (id: number) => boolean;
  isMarked: (id: number) => boolean;
  current: number;
  onSelect: (index: number) => void;
}

/** Jump to any question. Built for 200+ questions: 44px targets and filters. */
export default function QuestionPalette({ ids, isAnswered, isMarked, current, onSelect }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const grid = useRef<HTMLDivElement>(null);

  // keep the current question visible inside the scrolling grid only
  useEffect(() => {
    const cell = grid.current?.querySelector<HTMLElement>("[aria-current]");
    const box = grid.current?.closest<HTMLElement>(".overflow-y-auto");
    if (!cell || !box) return;
    const c = cell.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (c.top < b.top || c.bottom > b.bottom) box.scrollTop += c.top - b.top - b.height / 2;
  }, [current, filter]);

  const cells = ids.map((id, i) => ({ id, number: i + 1, answered: isAnswered(id), marked: isMarked(id), current: i === current }));
  const tabs: [Filter, string, typeof cells][] = [
    ["all", "All", cells],
    ["left", "Unanswered", cells.filter((c) => !c.answered)],
    ["marked", "Marked", cells.filter((c) => c.marked)],
  ];
  const shown = tabs.find(([key]) => key === filter)![2];

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show questions">
        {tabs.map(([key, label, list]) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            aria-pressed={filter === key}
            className={`min-h-[44px] rounded-full border px-3 text-sm font-medium ${
              filter === key ? "border-theme-deep bg-theme-deep text-white" : "border-slate-300 bg-white text-navy"
            }`}
          >
            {label} <span className="tabular-nums">{list.length}</span>
          </button>
        ))}
      </div>
      <div ref={grid} className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2.5 px-1 py-1">
        {shown.map((c) => (
          <Cell key={c.id} {...c} onSelect={onSelect} />
        ))}
      </div>
      {!shown.length && (
        <p className="py-6 text-center text-sm text-muted">
          {filter === "left" ? "Every question is answered." : "No question is marked for review."}
        </p>
      )}
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-line pt-3 text-xs text-ink">
        <li className="flex items-center gap-1.5">
          <span className="h-4 w-4 rounded border-2 border-theme bg-theme" /> Answered
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-4 w-4 rounded border-2 border-slate-300 bg-white" /> Not answered
        </li>
        <li className="flex items-center gap-1.5">
          <Flag size={14} className="text-theme-mark" fill="currentColor" /> Marked for review
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-4 w-4 rounded border-2 border-slate-300 ring-2 ring-theme-deep" /> You are here
        </li>
      </ul>
    </div>
  );
}
