import type { ReactNode } from "react";
import type { ThemeId } from "../../lib/theme";
import { backgroundUrl, useBackground } from "../../lib/backgrounds";

/*
 * Decoration for the themed screens: a faint tile for the page and line
 * drawings in the empty margins of wide screens. Content always sits on solid
 * cards above it. All of it is inline SVG: nothing to download.
 */

const tile = (svg: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160' fill='none' stroke='#12264a' stroke-width='1.2'>${svg}</svg>`)}")`;

const FIGURES = `<g fill='#12264a' fill-opacity='.09' stroke='none' font-family='monospace' font-size='12'><text x='128' y='46'>₹</text><text x='16' y='110'>1,250</text><text x='66' y='142'>÷ %</text></g>`;
const CRATE = `<path d='M44 70l12-6 12 6v14l-12 6-12-6zM44 70l12 6 12-6M56 76v14' stroke-opacity='.07'/>`;
const BARS = `<path d='M100 150v-14M110 150v-24M120 150v-18M130 150v-34' stroke-opacity='.08'/>`;

// both subjects together: the start page and the admin console. Accountancy and
// Commerce use the background pack the student chose (lib/backgrounds.ts).
const BOTH = tile(`<path d='M20 24h44M42 24v20' stroke-opacity='.09'/>${FIGURES}${CRATE}${BARS}`);
const TILES: Partial<Record<ThemeId, string>> = { home: BOTH, admin: BOTH };

const line = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinejoin: "round", strokeLinecap: "round" } as const;
type Art = (props: { className?: string }) => ReactNode;

const CalculatorArt: Art = ({ className }) => (
  <svg viewBox="0 0 120 150" className={className} {...line}>
    <rect x="12" y="6" width="96" height="138" rx="10" />
    <rect x="24" y="20" width="72" height="24" rx="3" />
    {[58, 80, 102].flatMap((y) => [24, 50, 76].map((x) => <rect key={`${x}${y}`} x={x} y={y} width="20" height="14" rx="3" />))}
    <path d="M24 130h46" />
    <path d="M78 127h18M78 133h18" className="text-theme-mark" stroke="currentColor" />
  </svg>
);
const BalanceSheetArt: Art = ({ className }) => (
  <svg viewBox="0 0 150 120" className={className} {...line}>
    <rect x="6" y="6" width="138" height="108" rx="4" />
    <path d="M6 26h138M75 26v88M16 40h30M16 54h38M16 68h26M85 40h34M85 54h26M85 68h38M58 40h8M58 54h8M58 68h8M129 40h6M129 54h6M129 68h6" />
    <path d="M52 92h16M52 97h16M120 92h16M120 97h16" className="text-theme-mark" stroke="currentColor" />
  </svg>
);
const GlobeArt: Art = ({ className }) => (
  <svg viewBox="0 0 140 140" className={className} {...line}>
    <circle cx="70" cy="70" r="58" />
    <ellipse cx="70" cy="70" rx="26" ry="58" />
    <path d="M12 70h116M22 40h96M22 100h96" />
    <path d="M34 92Q66 38 108 52" className="text-theme-mark" stroke="currentColor" strokeDasharray="4 5" />
  </svg>
);
const ShopArt: Art = ({ className }) => (
  <svg viewBox="0 0 150 120" className={className} {...line}>
    <path d="M8 46v66h70V46M4 46l8-22h62l8 22zM22 46V24M40 46V24M58 46V24M22 112V78h20v34M52 78h16v16H52z" />
    <path d="M96 112V88M112 112V72M128 112V56M144 112V36" />
    <path d="M94 66l18-16 14 6 18-26" className="text-theme-mark" stroke="currentColor" />
  </svg>
);

/** [left, right] drawing of each theme */
const ART: Record<ThemeId, [Art, Art]> = {
  acc: [CalculatorArt, BalanceSheetArt],
  com: [GlobeArt, ShopArt],
  home: [CalculatorArt, GlobeArt],
  admin: [BalanceSheetArt, ShopArt],
};

const corner = "absolute bottom-6 hidden w-36 text-theme-deep opacity-[0.16] min-[1400px]:block";

/** Wraps a screen in the colours and background of a theme. */
export default function ThemedPage({ theme, corners = true, children }: { theme: ThemeId; corners?: boolean; children: ReactNode }) {
  const [Left, Right] = ART[theme];
  const subject = theme === "com" ? "COM" : "ACC";
  const pack = useBackground(subject);
  const subjectPack = theme === "acc" || theme === "com";
  const image = subjectPack ? `url(${backgroundUrl(pack)})` : TILES[theme];
  return (
    <div data-theme={theme} data-pack={subjectPack ? pack : undefined} className="exam-page relative isolate">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
        {/* soft colour wash from the subject, then the artwork; only the chosen artwork is downloaded */}
        {subjectPack && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_15%_0%,rgb(var(--theme-soft))_0%,transparent_55%)]" />}
        {/* headings of the admin pages stand directly on the background */}
        <div
          className={`absolute inset-0 ${theme === "admin" ? "opacity-40" : ""}`}
          style={subjectPack ? { backgroundImage: image, backgroundSize: "320px 320px" } : { backgroundImage: image }}
        />
        {corners && (
          <>
            <Left className={`${corner} left-8`} />
            <Right className={`${corner} right-8`} />
          </>
        )}
      </div>
      {children}
    </div>
  );
}

/** Navy banner of the two login pages; the login card overlaps its lower edge. */
export function LoginBanner({ theme, icon, title, children }: { theme: ThemeId; icon: ReactNode; title: string; children: ReactNode }) {
  const [Left, Right] = ART[theme];
  return (
    <header className="relative overflow-hidden border-b-4 border-theme-mark bg-theme-deep pb-20 pt-7 text-white sm:pb-24 sm:pt-10">
      <div aria-hidden key={theme} className="anim-fade absolute inset-0">
        <Left className="absolute -bottom-6 -left-6 w-32 opacity-20 sm:left-[8%] sm:w-44" />
        <Right className="absolute -bottom-4 -right-8 w-36 opacity-20 sm:right-[8%] sm:w-52" />
      </div>
      <div className="relative mx-auto flex max-w-xl flex-col items-center px-6 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-theme shadow-lg ring-1 ring-white/30 transition-colors">{icon}</span>
        <h1 className="mt-3 text-2xl font-bold sm:text-3xl">{title}</h1>
        <p className="mt-1.5 text-[15px] text-white/85">{children}</p>
      </div>
    </header>
  );
}
