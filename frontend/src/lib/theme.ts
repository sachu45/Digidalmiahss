import { Calculator, Globe2, type LucideIcon } from "lucide-react";
import type { SubjectCode } from "./types";

export interface ExamThemeInfo {
  /** Value of the `data-theme` attribute; the colours live in index.css. */
  id: "acc" | "com";
  name: string;
  Icon: LucideIcon;
}

const THEMES: Record<SubjectCode, ExamThemeInfo> = {
  ACC: { id: "acc", name: "Accountancy", Icon: Calculator },
  COM: { id: "com", name: "Commerce", Icon: Globe2 },
};

/** Theme for the category the server reports for a paper. */
export function themeFor(code: SubjectCode | undefined): ExamThemeInfo {
  return THEMES[code ?? "COM"] ?? THEMES.COM;
}
