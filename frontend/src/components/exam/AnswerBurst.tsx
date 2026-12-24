import type { CSSProperties } from "react";
import type { ThemeId } from "../../lib/theme";

const BITS = 14;
const COLOURS = ["#15803d", "rgb(var(--theme-mark))", "rgb(var(--theme))", "#4ade80"];

/** Small celebration around the chosen option: coins for Accountancy, parcels
 *  for Commerce. Pure CSS, removed from sight when it ends. */
export default function AnswerBurst({ theme, marks }: { theme: ThemeId; marks: number }) {
  return (
    <span aria-hidden data-testid="burst" className="pointer-events-none absolute inset-0 z-10">
      <span className="absolute left-7 top-1/2">
        {Array.from({ length: BITS }, (_, i) => {
          const angle = (i / BITS) * 2 * Math.PI + (i % 2 ? 0.2 : 0);
          const far = i % 2 ? 78 : 50;
          const style = {
            "--x": `${Math.round(Math.cos(angle) * far * 1.25)}px`,
            "--y": `${Math.round(Math.sin(angle) * far)}px`,
            "--r": `${i * 47}deg`,
            background: COLOURS[i % COLOURS.length],
            animationDelay: `${(i % 3) * 40}ms`,
          } as CSSProperties;
          return (
            <span
              key={i}
              style={style}
              className={`burst-bit absolute -ml-1.5 -mt-1.5 flex h-3 w-3 items-center justify-center text-[8px] font-bold text-white ${
                theme === "acc" ? "rounded-full" : "rounded-[3px]"
              }`}
            >
              {theme === "acc" ? "₹" : ""}
            </span>
          );
        })}
      </span>
      <span className="anim-float absolute -top-3 right-4 rounded-full bg-green-700 px-2.5 py-0.5 text-sm font-bold text-white shadow">
        +{marks}
      </span>
    </span>
  );
}
