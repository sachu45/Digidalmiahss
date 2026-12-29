import { Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatClock } from "../../lib/api";

const ANNOUNCE = [600, 300, 60];

/** Counts down to a fixed moment, so a sleeping or throttled page is right
 *  again on its first tick. Keeps its own state: ticking re-renders only this. */
export default function ExamTimer({ deadline, onExpire }: { deadline: number; onExpire: () => void }) {
  const left = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(left);
  const expire = useRef(onExpire);
  expire.current = onExpire;

  useEffect(() => {
    let done = false;
    const tick = () => {
      const now = left();
      setSeconds(now);
      if (now === 0 && !done) {
        done = true;
        clearInterval(id);
        expire.current();
      }
    };
    const id = setInterval(tick, 1000);
    tick();
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline]);

  const level = seconds <= 60 ? "last" : seconds <= 300 ? "low" : "ok";
  const announced = [...ANNOUNCE].reverse().find((s) => seconds <= s);
  return (
    <div className="shrink-0">
      <div
        role="timer"
        aria-label={`Time left ${formatClock(seconds)}`}
        data-level={level}
        className={`flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-lg font-bold tabular-nums ${
          level === "last" ? "bg-red-600 text-white" : level === "low" ? "bg-amber-300 text-slate-900" : "bg-white/15 text-white"
        }`}
      >
        <Clock size={17} aria-hidden />
        {formatClock(seconds)}
      </div>
      <span className="sr-only" aria-live="assertive">
        {announced && seconds > 0 ? `${announced / 60} minute${announced === 60 ? "" : "s"} or less remaining` : ""}
      </span>
    </div>
  );
}
