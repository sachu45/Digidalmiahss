import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import Welcome from "../pages/student/Welcome";

let combos: Record<string, unknown>;
const paper = (code: string) => ({ title: "Paper", subject_code: code, question_count: 98, duration_minutes: 90 });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ available: true, combos, valid_keys: [] })));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const open = () => render(<MemoryRouter><Welcome /></MemoryRouter>).container;
const choice = (key: string) => document.querySelector<HTMLOptionElement>(`#combo option[value="${key}"]`)!;

test("a paper published while the page is open appears by itself", async () => {
  combos = {};
  open();
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(choice("12th-accountancy-english").disabled).toBe(true);
  combos = { "12th-accountancy-english": paper("ACC") };
  await act(() => vi.advanceTimersByTimeAsync(10_100));
  expect(choice("12th-accountancy-english").disabled).toBe(false);
});

test("the page takes the theme of the chosen subject and remembers the student", async () => {
  combos = { "12th-accountancy-english": paper("ACC"), "12th-commerce-english": paper("COM") };
  localStorage.setItem("mcq_phone_student", JSON.stringify({ name: "Priya", standard: "12th", section: "A" }));
  const page = open();
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("Priya");
  const theme = () => page.querySelector("[data-theme]")!.getAttribute("data-theme");
  expect(theme()).toBe("home");
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  for (const [key, id] of [["12th-accountancy-english", "acc"], ["12th-commerce-english", "com"]]) {
    await user.selectOptions(document.querySelector("#combo")!, key);
    expect(theme()).toBe(id);
  }
});
