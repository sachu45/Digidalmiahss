import { api, ApiError } from "./api";

export interface PendingAnswer {
  option_id: number | null;
  marked: boolean;
}

export interface AnswerResult {
  question_id: number;
  ok: boolean;
  detail?: string;
  option_id?: number | null;
  correct_option_id?: number | null;
  key_missing?: boolean;
  explanation?: string;
}

export type SyncState = "saved" | "saving" | "offline";

interface Handlers {
  onResults: (results: AnswerResult[]) => void;
  onState: (state: SyncState, waiting: number) => void;
  /** The server says this examination is over (time up, or submitted elsewhere). */
  onClosed: () => void;
  onDeadline: (deadline: number) => void;
}

const LAZY_MS = 20_000;
const storageKey = (token: string) => `mcq_exam_state_pending_${token}`;

/**
 * Every answer is written to the phone first and then sent. If sending fails
 * it stays queued — across reloads — and is retried until the server confirms.
 */
export class AnswerSync {
  private pending: Map<number, PendingAnswer>;
  private sending = false;
  private stopped = false;
  private failures = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private token: string,
    private on: Handlers
  ) {
    let stored: [number, PendingAnswer][] = [];
    try {
      stored = JSON.parse(localStorage.getItem(storageKey(token)) ?? "[]");
    } catch {
      /* damaged entry: start empty */
    }
    this.pending = new Map(stored);
  }

  /** Answers the server has not confirmed yet. */
  waiting() {
    return [...this.pending].map(([question_id, value]) => ({ question_id, ...value }));
  }

  /** `soon: false` lets something small (a review mark) wait for the next
   *  answer instead of costing a request of its own. */
  queue(questionId: number, value: PendingAnswer, soon = true) {
    this.pending.set(questionId, value);
    this.store();
    if (soon) this.flush();
    else if (!this.sending && !this.failures) {
      clearTimeout(this.timer);
      this.timer = setTimeout(this.flush, LAZY_MS);
    }
  }

  /** Send now, e.g. when the connection is back. */
  flush = async () => {
    if (this.sending || this.stopped || !this.pending.size) return;
    clearTimeout(this.timer);
    this.sending = true;
    if (!this.failures) this.on.onState("saving", this.pending.size);
    const batch = new Map(this.pending);
    const sentAt = Date.now();
    try {
      const res = await api<{ expired?: boolean; remaining_seconds?: number | null; results: AnswerResult[] }>(
        `/public/session/${this.token}/answers`,
        { method: "POST", token: null, timeoutMs: 15_000, body: { answers: this.waiting() } }
      );
      if (this.stopped) return;
      if (res.expired) return this.on.onClosed();
      this.failures = 0;
      // keep anything the student changed while this request was on its way
      for (const [id, value] of batch) if (this.pending.get(id) === value) this.pending.delete(id);
      this.store();
      if (res.remaining_seconds != null) this.on.onDeadline(sentAt + res.remaining_seconds * 1000);
      this.on.onResults(res.results);
      this.on.onState(this.pending.size ? "saving" : "saved", this.pending.size);
    } catch (err) {
      if (this.stopped) return;
      if (err instanceof ApiError && !err.temporary) return this.on.onClosed();
      this.failures += 1;
      this.on.onState("offline", this.pending.size);
    } finally {
      this.sending = false;
      if (!this.stopped && this.pending.size) {
        this.timer = setTimeout(this.flush, this.failures ? Math.min(30_000, 1000 * 2 ** this.failures) : 0);
      }
    }
  };

  /** Stop for good. `forget` also drops the stored queue (after submission). */
  stop(forget = false) {
    this.stopped = true;
    clearTimeout(this.timer);
    if (forget) localStorage.removeItem(storageKey(this.token));
  }

  private store() {
    try {
      if (this.pending.size) localStorage.setItem(storageKey(this.token), JSON.stringify([...this.pending]));
      else localStorage.removeItem(storageKey(this.token));
    } catch {
      /* storage full or blocked: the in-memory queue still works */
    }
  }
}
