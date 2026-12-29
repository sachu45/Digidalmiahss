import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test } from "vitest";
import BackgroundPicker from "../components/exam/BackgroundPicker";
import ThemedPage from "../components/exam/ThemeBackdrop";
import { BACKGROUNDS, DEFAULT_BACKGROUND, chooseBackground, getBackground } from "../lib/backgrounds";

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

test("every pack has its own artwork id and belongs to one subject", () => {
  const ids = BACKGROUNDS.map((b) => b.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(BACKGROUNDS.filter((b) => b.category === "ACC").length).toBeGreaterThanOrEqual(15);
  expect(BACKGROUNDS.filter((b) => b.category === "COM").length).toBeGreaterThanOrEqual(15);
});

test("a student gets the default background until they choose one, and the choice is remembered", () => {
  expect(getBackground("ACC")).toBe(DEFAULT_BACKGROUND.ACC);
  chooseBackground("ACC", "auditing");
  expect(getBackground("ACC")).toBe("auditing");
  expect(getBackground("COM")).toBe(DEFAULT_BACKGROUND.COM);
});

test("a pack from the other subject, or an unknown id, is refused", () => {
  chooseBackground("ACC", "banking");
  chooseBackground("COM", "not-a-pack");
  expect(getBackground("ACC")).toBe(DEFAULT_BACKGROUND.ACC);
  expect(getBackground("COM")).toBe(DEFAULT_BACKGROUND.COM);
});

test("a corrupted saved value falls back to the default", () => {
  localStorage.setItem("exam-backgrounds", "{not json");
  expect(getBackground("COM")).toBe(DEFAULT_BACKGROUND.COM);
});

test("choosing in the picker switches the open page at once, without a reload", async () => {
  const user = userEvent.setup();
  const { container } = render(
    <ThemedPage theme="acc">
      <BackgroundPicker category="ACC" />
    </ThemedPage>
  );
  const page = () => container.querySelector("[data-theme]") as HTMLElement;
  expect(page().dataset.pack).toBe(DEFAULT_BACKGROUND.ACC);

  await user.click(screen.getByRole("button", { name: /background/i }));
  await user.click(screen.getByRole("button", { name: /Bank Reconciliation/ }));
  await act(async () => undefined);

  expect(page().dataset.pack).toBe("bank-reconciliation");
  expect(localStorage.getItem("exam-backgrounds")).toContain("bank-reconciliation");
  expect(screen.getByRole("button", { name: /Bank Reconciliation/ }).getAttribute("aria-pressed")).toBe("true");
});
