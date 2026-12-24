import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ExamTimer from "../components/exam/ExamTimer";
import { arrange } from "../lib/phoneStore";
import Exam from "../pages/student/Exam";

const TOTAL = 220;
let server: {
  subject: "ACC" | "COM";
  online: boolean;
  saved: Record<number, { option_id: number | null; marked: boolean }>;
  submitted: number;
  remaining: number;
  calls: string[];
};

/** In-memory stand-in for the API. The right option is always (B). */
async function fakeFetch(url: string, init?: RequestInit) {
  if (!server.online) throw new TypeError("Failed to fetch");
  const reply = (body: unknown) => new Response(JSON.stringify(body));
  const store = () => {
    const { answers = [] } = JSON.parse((init?.body as string) ?? "{}");
    return answers.map((a: any) => {
      const before = server.saved[a.question_id]?.option_id ?? null;
      server.saved[a.question_id] = { option_id: before ?? a.option_id, marked: a.marked };
      const id = server.saved[a.question_id].option_id;
      return { question_id: a.question_id, ok: true, option_id: id, correct_option_id: id && a.question_id * 10 + 2, explanation: id ? "Why" : "" };
    });
  };
  if (url.endsWith("/answers")) return reply({ ok: true, remaining_seconds: server.remaining, results: store() });
  if (url.endsWith("/submit")) {
    store();
    server.submitted += 1;
    return reply({ status: "submitted" });
  }
  server.calls.push(url.replace(/^.*\/public/, ""));
  if (url.includes("/paper/"))
    return reply({
      questions: Array.from({ length: TOTAL }, (_, i) => ({
        id: i + 1,
        display_number: String(i + 1),
        text: `Question text ${i + 1}`,
        topic: "",
        marks: 1,
        options: ["a", "b", "c", "d"].map((label, k) => ({ id: (i + 1) * 10 + k + 1, label, text: `Option ${label}${i + 1}` })),
      })),
    });
  const session = { token: "tok", status: "active", exam_title: "Paper", class_subject: "12th-x", language: "english", student_name: "P", subject_code: server.subject, auto_submitted: false, remaining_seconds: server.remaining };
  if (!url.endsWith("/state")) return reply(session);
  return reply({
    session,
    paper: "/public/paper/1/1-key",
    question_order: null,
    shuffle_options: false,
    saved: server.saved,
    feedback: Object.fromEntries(Object.entries(server.saved).filter(([, a]) => a.option_id).map(([id]) => [id, { correct_option_id: Number(id) * 10 + 2 }])),
    remaining_seconds: server.remaining,
  });
}

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}
function open() {
  return render(
    <MemoryRouter initialEntries={["/exam"]}>
      <Where />
      <Routes>
        <Route path="/exam" element={<Exam />} />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>
  );
}
const option = (text: string) => screen.getByRole("button", { name: new RegExp(text) });

// one for upright and one for sideways phones; CSS shows only one of them
const submitButton = () => screen.getAllByRole("button", { name: "Submit exam" })[0];

beforeEach(() => {
  server = { subject: "COM", online: true, saved: {}, submitted: 0, remaining: 1800, calls: [] };
  localStorage.clear();
  localStorage.setItem("mcq_session_token", "tok");
  vi.stubGlobal("fetch", fakeFetch);
  window.scrollTo = vi.fn() as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test.each([["ACC", "acc"], ["COM", "com"]] as const)("%s papers get the %s theme on every question", async (code, theme) => {
  server.subject = code;
  const { container } = open();
  await screen.findByText("Question text 1");
  for (let i = 2; i <= 6; i += 1) {
    await userEvent.click(screen.getByRole("button", { name: "Next question" }));
    screen.getByText(`Question text ${i}`);
    expect(container.querySelectorAll(`[data-theme=${theme}]`)).toHaveLength(1);
  }
});

test("answering shows the verdict and locks the choice", async () => {
  open();
  await screen.findByText("Question text 1");
  await userEvent.click(option("Option c1"));
  await screen.findByText(/correct answer is \(B\) Option b1/);
  screen.getByText("Why");
  await userEvent.click(option("Option b1"));
  screen.getByText(/Your first choice is final\.$/, { selector: "[role=alert] span" });
  expect(server.saved[1].option_id).toBe(13);
  expect(option("Option c1").getAttribute("aria-pressed")).toBe("true");
});

test("palette reaches any of 220 questions and filters them", async () => {
  server.saved = { 1: { option_id: 12, marked: false }, 2: { option_id: null, marked: true }, 3: { option_id: 31, marked: true } };
  open();
  await screen.findByText("Question text 1");
  await userEvent.click(screen.getByRole("button", { name: /Open question list/ }));
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getAllByRole("button", { name: /^Question \d+,/ })).toHaveLength(TOTAL);
  sheet.getByRole("button", { name: "Question 3, answered, marked for review" });
  await userEvent.click(sheet.getByRole("button", { name: /^Marked/ }));
  expect(sheet.getAllByRole("button", { name: /^Question \d+,/ })).toHaveLength(2);
  await userEvent.click(sheet.getByRole("button", { name: /^Unanswered/ }));
  await userEvent.click(sheet.getByRole("button", { name: "Question 220, not answered" }));
  screen.getByText("Question text 220");
  expect(screen.queryByRole("dialog")).toBeNull();
  screen.getByRole("button", { name: /Finish/ });
});

test("submitting asks first, with exact counts", async () => {
  server.saved = { 1: { option_id: 12, marked: true }, 2: { option_id: 21, marked: false } };
  open();
  await screen.findByText("Question text 1");
  await userEvent.click(submitButton());
  expect(screen.getByRole("dialog").textContent).toContain("218 questions have no answer");
  await userEvent.click(screen.getByRole("button", { name: "Go back" }));
  expect(server.submitted).toBe(0);
  await userEvent.click(submitButton());
  await userEvent.click(screen.getByRole("button", { name: "Submit now" }));
  await waitFor(() => expect(screen.getByTestId("path").textContent).toBe("/complete"));
  expect(server.submitted).toBe(1);
});

test("answers given offline are kept and travel with the submission", async () => {
  open();
  await screen.findByText("Question text 1");
  server.online = false;
  await userEvent.click(option("Option a1"));
  await screen.findByText(/1 answer is kept on this phone/);
  server.online = true;
  await userEvent.click(submitButton());
  await userEvent.click(screen.getByRole("button", { name: "Submit now" }));
  await waitFor(() => expect(server.submitted).toBe(1));
  expect(server.saved[1].option_id).toBe(11);
  expect(Object.keys(localStorage)).toEqual(["mcq_session_token"]);
});

test("a reload without a connection continues from the phone", async () => {
  const first = open();
  await screen.findByText("Question text 1");
  await userEvent.click(option("Option b1"));
  await screen.findByText("Correct answer!");
  await userEvent.click(screen.getByRole("button", { name: "Next question" }));
  server.online = false;
  await userEvent.click(option("Option a2"));
  first.unmount();

  open();
  await screen.findByText("Question text 2");
  expect(option("Option a2").getAttribute("aria-pressed")).toBe("true");
  await screen.findByText(/1 answer is kept on this phone/);
  await userEvent.click(screen.getByRole("button", { name: "Previous question" }));
  screen.getByText("Correct answer!");
});

test("the paper is downloaded once, however often the page is reloaded", async () => {
  for (let i = 0; i < 3; i += 1) {
    const page = open();
    await screen.findByText("Question text 1");
    await waitFor(() => expect(server.calls.filter((u) => u.endsWith("/state"))).toHaveLength(i + 1));
    page.unmount();
  }
  expect(server.calls.filter((u) => u.includes("/paper/"))).toHaveLength(1);
});

test("animations play for a new verdict only", async () => {
  const { container } = open();
  await screen.findByText("Question text 1");
  await userEvent.click(option("Option b1"));
  await screen.findByTestId("burst");
  expect(option("Option b1").className).toContain("anim-right");
  await userEvent.click(screen.getByRole("button", { name: "Next question" }));
  await userEvent.click(option("Option d2"));
  await screen.findByText(/Incorrect/);
  expect(option("Option d2").className).toContain("anim-wrong");
  expect(option("Option b2").className).toContain("anim-reveal");
  expect(screen.queryByTestId("burst")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Previous question" }));
  screen.getByText("Correct answer!");
  expect(container.querySelector(".anim-right, .anim-wrong, .anim-reveal, [data-testid=burst]")).toBeNull();
});

test("a review mark waits for the next answer instead of costing a request", async () => {
  open();
  await screen.findByText("Question text 1");
  await userEvent.click(screen.getByRole("button", { name: /^Mark\s*for review/ }));
  await new Promise((r) => setTimeout(r, 50));
  expect(server.saved[1]).toBeUndefined();
  await userEvent.click(option("Option b1"));
  await screen.findByText("Correct answer!");
  expect(server.saved[1]).toEqual({ option_id: 12, marked: true });
});

test("each phone shuffles by itself, always the same way", () => {
  const paper = Array.from({ length: 200 }, (_, i) => ({
    id: i + 1, display_number: "", text: "", topic: "", marks: 1,
    options: ["a", "b", "c", "d"].map((label, k) => ({ id: i * 10 + k, label, text: label })),
  }));
  const order = paper.map((q) => q.id).reverse();
  const one = arrange(paper, "one", order, true);
  expect(one.map((q) => q.id)).toEqual(order);
  expect(arrange(paper, "one", order, true)).toEqual(one);
  expect(arrange(paper, "two", order, true)).not.toEqual(one);
  // every option is about equally often on top
  for (const label of ["a", "b", "c", "d"]) {
    const top = one.filter((q) => q.options[0].label === label).length;
    expect(top).toBeGreaterThan(25);
    expect(top).toBeLessThan(80);
  }
});

test("time running out submits without asking", async () => {
  server.remaining = 1;
  open();
  await waitFor(() => expect(server.submitted).toBe(1), { timeout: 4000 });
});

test("no connection at start offers a retry", async () => {
  server.online = false;
  open();
  await screen.findByText(/Could not reach the server/);
  server.online = true;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Question text 1");
});

test.each([[1200, "ok"], [299, "low"], [45, "last"]])("%i seconds left looks %s", (seconds, level) => {
  render(<ExamTimer deadline={Date.now() + seconds * 1000} onExpire={() => {}} />);
  expect(screen.getByRole("timer").dataset.level).toBe(level);
});
