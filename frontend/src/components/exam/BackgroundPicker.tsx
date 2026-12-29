import { Check, Palette } from "lucide-react";
import { useState } from "react";
import {
  CATEGORY_NAME,
  backgroundUrl,
  backgroundsIn,
  chooseBackground,
  useBackground,
  type BackgroundCategory,
} from "../../lib/backgrounds";
import Sheet from "../Sheet";

const ORDER: BackgroundCategory[] = ["ACC", "COM"];

/**
 * Button that opens a preview of every background. The artwork files are only
 * requested when the sheet is open; the choice applies at once and is saved.
 */
export default function BackgroundPicker({ category, tone = "dark" }: { category?: BackgroundCategory; tone?: "dark" | "light" }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 text-sm font-semibold ${
          tone === "dark" ? "text-white" : "text-theme underline"
        }`}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <Palette size={16} aria-hidden /> Background
      </button>
      {open && (
        <Sheet
          title="Choose a background"
          onClose={() => setOpen(false)}
          tall
          footer={
            <button type="button" className="btn-theme w-full" onClick={() => setOpen(false)}>
              Done
            </button>
          }
        >
          <p className="mb-4 text-sm text-ink">
            Pick a background for each subject. It applies straight away and is remembered on this device. Your answers are not affected.
          </p>
          {(category ? [category, ...ORDER.filter((c) => c !== category)] : ORDER).map((cat) => (
            <Section key={cat} category={cat} />
          ))}
        </Sheet>
      )}
    </>
  );
}

function Section({ category }: { category: BackgroundCategory }) {
  const selected = useBackground(category);
  return (
    <section className="mb-5 last:mb-0" aria-labelledby={`bg-${category}`}>
      <h3 id={`bg-${category}`} className="mb-2 text-sm font-bold uppercase tracking-wide text-theme-deep">
        {CATEGORY_NAME[category]}
      </h3>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {backgroundsIn(category).map((pack) => {
          const on = pack.id === selected;
          return (
            <li key={pack.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => chooseBackground(category, pack.id)}
                className={`flex min-h-[64px] w-full items-center gap-3 rounded-xl border p-2 text-left transition-colors ${
                  on ? "border-theme bg-theme-soft ring-2 ring-theme" : "border-slate-300 bg-white hover:bg-slate-50"
                }`}
              >
                <img
                  src={backgroundUrl(pack.id)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width={56}
                  height={56}
                  className="h-14 w-14 shrink-0 rounded-lg bg-white object-cover ring-1 ring-slate-200"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-navy">{pack.name}</span>
                  <span className="block text-xs text-ink/75">{pack.hint}</span>
                </span>
                {on && <Check size={18} className="shrink-0 text-theme" aria-label="Selected" />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
