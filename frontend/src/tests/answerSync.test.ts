import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AnswerSync, type AnswerResult } from "../lib/answerSync";

type Reply = { status?: number; body?: unknown } | "offline";
let replies: Reply[] = [];
let sent: { question_id: number; option_id: number | null; marked: boolean }[][] = [];

function make() {
  const on = { onResults: vi.fn<(r: AnswerResult[]) => void>(), onState: vi.fn(), onClosed: vi.fn(), onDeadline: vi.fn() };
  return { on, sync: new AnswerSync("t", on) };
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const A = { option_id: 10, marked: false };

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  replies = [];
  sent = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const reply = replies.shift() ?? { body: { ok: true, remaining_seconds: 60, results: [] } };
    if (reply === "offline") throw new TypeError("Failed to fetch");
    sent.push(JSON.parse(init.body as string).answers);
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("sends at once and forgets only after the server confirms", async () => {
  const { sync, on } = make();
  sync.queue(1, A);
  expect(localStorage.length).toBe(1);
  await settle();
  expect(sent).toEqual([[{ question_id: 1, ...A }]]);
  expect(localStorage.length).toBe(0);
  expect(on.onState).toHaveBeenLastCalledWith("saved", 0);
});

test("keeps answers while offline and sends them together later", async () => {
  const { sync, on } = make();
  replies = ["offline", "offline"];
  sync.queue(1, A);
  await settle();
  expect(on.onState).toHaveBeenLastCalledWith("offline", 1);
  sync.queue(2, { option_id: 20, marked: true });
  await settle();
  expect(on.onState).toHaveBeenLastCalledWith("offline", 2);
  await vi.advanceTimersByTimeAsync(5000);
  expect(sent).toHaveLength(1);
  expect(sent[0].map((a) => a.question_id)).toEqual([1, 2]);
  expect(sync.waiting()).toEqual([]);
});

test("unsent answers survive a page reload", async () => {
  replies = ["offline"];
  const first = make();
  first.sync.queue(1, A);
  await settle();
  first.sync.stop();
  const second = make();
  expect(second.sync.waiting()).toEqual([{ question_id: 1, ...A }]);
  await second.sync.flush();
  expect(sent).toHaveLength(1);
});

test("a change made while sending is sent as well", async () => {
  const { sync } = make();
  sync.queue(1, { option_id: null, marked: true });
  sync.queue(1, { option_id: 10, marked: true });
  await vi.advanceTimersByTimeAsync(5);
  expect(sent.map((batch) => batch[0].option_id)).toEqual([null, 10]);
  expect(sync.waiting()).toEqual([]);
});

test.each([[{ status: 409, body: { detail: "already submitted" } }], [{ body: { expired: true, results: [] } }]])(
  "stops when the examination is over",
  async (reply) => {
    replies = [reply];
    const { sync, on } = make();
    sync.queue(1, A);
    await settle();
    expect(on.onClosed).toHaveBeenCalledOnce();
  }
);

test("server errors are retried, not treated as the end", async () => {
  replies = [{ status: 503 }];
  const { sync, on } = make();
  sync.queue(1, A);
  await vi.advanceTimersByTimeAsync(3000);
  expect(on.onClosed).not.toHaveBeenCalled();
  expect(sent).toHaveLength(2);
});
