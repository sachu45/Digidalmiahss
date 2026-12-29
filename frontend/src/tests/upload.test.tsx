import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import PaperUpload from "../components/admin/PaperUpload";
import * as client from "../lib/api";

const result = {
  exam_id: 7,
  title: "Paper",
  question_count: 199,
  warnings: [],
  answer_key: {},
  timings_ms: { parse: 1, database: 1 },
  report: {
    found: 200, saved: 199, verified: 199, options_saved: 796, with_answer: 198, skipped_duplicates: 1, needs_attention: ["30"],
    issues: [
      { number: "50", code: "duplicate_skipped", blocking: false, message: "Same as question 49; skipped." },
      { number: "30", code: "invalid_key", blocking: true, message: "The key says X, which is not an option." },
    ],
  },
};
const upload = vi.spyOn(client, "uploadFile");
const choose = (name: string, bytes = 10) => {
  const file = new File(["x"], name);
  Object.defineProperty(file, "size", { value: bytes });
  fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file] } });
};

beforeEach(() => {
  upload.mockReset();
  vi.spyOn(client, "api").mockResolvedValue({ max_mb: 4, paper_types: [".csv", ".docx", ".png", ".xlsx"] });
});
afterEach(cleanup);

test("wrong or oversized files are explained before anything is sent", async () => {
  render(<PaperUpload onSaved={() => {}} />);
  choose("old.doc");
  expect((await screen.findByRole("alert")).textContent).toMatch(/cannot be read.*new format/);
  choose("big.docx", 5 * 1024 * 1024);
  expect(screen.getByRole("alert").textContent).toMatch(/limit is 4 MB/);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /Upload paper/ }).disabled).toBe(true);
});

test("a failure keeps the file and can be retried; the report shows verified numbers", async () => {
  const saved = vi.fn();
  upload.mockRejectedValueOnce(new client.ApiError("The database could not store the paper.", 503));
  upload.mockResolvedValueOnce(result);
  render(<PaperUpload onSaved={saved} />);
  choose("p.xlsx");
  await userEvent.click(screen.getByRole("button", { name: /Upload paper/ }));
  expect((await screen.findByRole("alert")).textContent).toContain("could not store");
  expect(screen.queryByLabelText("Upload report")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
  const report = await screen.findByLabelText("Upload report");
  expect(report.textContent).toContain("199 questions saved");
  expect([...report.querySelectorAll("li")][0].textContent).toContain("Q 30"); // blocking first
  expect(saved).toHaveBeenCalledWith(7);
});

test("a lost connection never claims success or failure", async () => {
  const saved = vi.fn();
  upload.mockRejectedValueOnce(new client.ApiError("x", 0));
  render(<PaperUpload onSaved={saved} />);
  choose("p.xlsx");
  await userEvent.click(screen.getByRole("button", { name: /Upload paper/ }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/check the paper list/);
  expect(saved).toHaveBeenCalledWith();
});
