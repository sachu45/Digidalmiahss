/*
 * What the phone keeps for itself, so the server only has to do what must not
 * be left to a phone: the clock, checking answers and the final score.
 *
 * Everything here is a convenience copy. Losing it (private mode, full or
 * cleared storage) only means downloading again.
 */
import { api } from "./api";
import type { ExamInfo, ExamQuestion, FullReport, SessionInfo } from "./types";

const PREFIX = "mcq_phone_";

export function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key) ?? "null");
  } catch {
    return null;
  }
}

export function write(key: string, value: unknown) {
  try {
    if (value == null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
}

// ------------------------------------------------------------------- the exam

export interface Checked {
  correct_option_id: number | null;
  explanation?: string;
}

/** Reply of /session/{token}/state: everything but the questions. */
export interface ServerState {
  session: SessionInfo;
  paper?: string;
  question_order: number[] | null;
  shuffle_options: boolean;
  saved: Record<number, { option_id: number | null; marked: boolean }>;
  feedback: Record<number, Checked>;
  remaining_seconds: number | null;
}

/** The sitting as this phone last knew it. */
export interface Sitting {
  token: string;
  session: SessionInfo;
  paper: string;
  order: number[] | null;
  shuffleOptions: boolean;
  deadline: number;
  answers: Record<number, number | null>;
  marked: Record<number, boolean>;
  feedback: Record<number, Checked>;
}

export function loadSitting(token: string): { sitting: Sitting; questions: ExamQuestion[] } | null {
  const sitting = read<Sitting>("sitting");
  const paper = read<{ path: string; questions: ExamQuestion[] }>("paper");
  if (!sitting || sitting.token !== token || !paper || paper.path !== sitting.paper) return null;
  return { sitting, questions: paper.questions };
}

/** The paper from this phone, else from the nearest CDN node. */
export async function loadPaper(path: string): Promise<ExamQuestion[]> {
  const kept = read<{ path: string; questions: ExamQuestion[] }>("paper");
  if (kept?.path === path) return kept.questions;
  const { questions } = await api<{ questions: ExamQuestion[] }>(path, { token: null });
  write("paper", { path, questions });
  return questions;
}

/** Same input, same number — on every phone and after every reload. */
export function stableHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Put the shared paper into this student's order. */
export function arrange(
  questions: ExamQuestion[],
  token: string,
  order: number[] | null,
  shuffleOptions: boolean
): ExamQuestion[] {
  const rank = new Map((order ?? []).map((id, i) => [id, i]));
  const sorted = order ? [...questions].sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9)) : questions;
  if (!shuffleOptions) return sorted;
  return sorted.map((q) => {
    const place = (label: string) => stableHash(`${label}:${q.id}:${token}`);
    return { ...q, options: [...q.options].sort((a, b) => place(a.label) - place(b.label)) };
  });
}

export function forgetSitting() {
  write("sitting", null);
  write("paper", null);
}

// ----------------------------------------------------------------- the report

/** A submitted report never changes: fetched once, then read from the phone. */
export async function loadReport(token: string): Promise<FullReport> {
  const kept = read<{ token: string; report: FullReport }>("report");
  if (kept?.token === token) return kept.report;
  const report = await api<FullReport>(`/public/session/${token}/report`, { token: null });
  write("report", { token, report });
  return report;
}

// ------------------------------------------------------------ the start page

export const loadExamInfo = async () => {
  const info = await api<ExamInfo>("/public/exam-info", { token: null });
  write("exam_info", info);
  return info;
};

