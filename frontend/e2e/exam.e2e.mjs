/* Browser test of the whole platform in installed Google Chrome.
 *
 *   BASE=http://127.0.0.1:8123 ADMIN_USERNAME=… ADMIN_PASSWORD=… npm run e2e
 *
 * It uploads and PUBLISHES papers, so point it at a test instance only.
 * SHOTS=<folder> also saves screenshots. */
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

// PART=1/2 and PART=2/2 can run at the same time once the papers are uploaded
const { BASE = "http://127.0.0.1:8000", ADMIN_USERNAME, ADMIN_PASSWORD, SHOTS, VERCEL_OIDC_TOKEN, PART, SKIP_UPLOAD } = process.env;
if (/digidalmia-exam\.vercel\.app/.test(BASE)) throw new Error("Refusing to run against production.");
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
// lets the test into a protected Vercel preview (see `vercel env run`)
const headers = VERCEL_OIDC_TOKEN ? { "x-vercel-trusted-oidc-idp-token": VERCEL_OIDC_TOKEN } : {};
const problems = [];
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const t0 = Date.now();

const THEMES = {
  acc: { subject: "12th-accountancy", standard: "12th", n: 250, topic: "Depreciation on ₹ 2,50,000 @ 10% — நேர்கோட்டு முறை; x² ≥ 5 & “a < b”" },
  com: { subject: "11th-commerce", standard: "11th", n: 220, topic: "Which aid to trade removes the hindrance of place? — வணிகம்; 1/3 of $ 12,500" },
};
const ANSWER = (i) => "abcd"[(i * 7) % 4];
const text = (t, i) => `${THEMES[t].topic} (item ${i})?`;
function csv(theme) {
  const rows = [["No", "Question", "Option A", "Option B", "Option C", "Option D", "Answer", "Explanation"]];
  for (let i = 1; i <= THEMES[theme].n; i++) {
    const long = i % 10 === 0 ? " with a much longer explanation that has to wrap over several lines on a small phone without overlapping" : "";
    rows.push([i, text(theme, i), `Alpha ${i}`, `Beta, ${i}${long}`, `"Gamma" ${i}`, `₹ ${i}.50`, ANSWER(i), i % 5 ? "" : `Rule ${i}`]);
  }
  return "\ufeff" + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
}

const browser = await chromium.launch({ channel: "chrome" });
async function open(name, width, height, extra = {}) {
  const phone = Math.min(width, height) < 600;
  const context = await browser.newContext({ baseURL: BASE, viewport: { width, height }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, extraHTTPHeaders: headers, ...extra });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.offline = false;
  page.on("pageerror", (e) => problems.push(`${name}: page error ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !page.offline && problems.push(`${name}: console ${m.text()}`));
  page.on("response", (r) => r.status() >= 400 && problems.push(`${name}: HTTP ${r.status()} ${r.url()}`));
  page.on("dialog", (d) => d.accept());
  return { context, page, name };
}
const shot = (page, file) => SHOTS && page.screenshot({ path: `${SHOTS}/${file}.png` });

/** No sideways scrolling, nothing cut off, targets big enough for a thumb. */
async function layout(page, where, touch = true) {
  const bad = await page.evaluate((touch) => {
    const out = [];
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > w) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${w})`);
    const root = document.querySelector("[role=dialog]") ?? document;
    for (const el of root.querySelectorAll("button, a[href], select, input:not(.sr-only):not([type=checkbox]):not([type=radio])")) {
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).visibility === "hidden") continue;
      const label = (el.getAttribute("aria-label") || el.textContent || el.id).trim().slice(0, 30);
      if (r.right > w + 1 || r.left < -1) out.push(`"${label}" is outside the screen`);
      if (touch && (r.height < 43.5 || r.width < 43.5)) out.push(`"${label}" is only ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return out;
  }, touch);
  for (const b of bad) problems.push(`${where}: ${b}`);
}

// ------------------------------------------------------- admin, on a phone
async function uploadAll() {
  const { context, page } = await open("admin 360", 360, 740);
  await page.goto("/admin/login");
  await page.locator("[data-theme=admin] form").waitFor();
  await page.waitForTimeout(400);
  await layout(page, "admin login 360");
  await shot(page, "admin-login-360");
  const inputs = page.locator("form input");
  await inputs.nth(0).fill(ADMIN_USERNAME);
  await inputs.nth(1).fill(ADMIN_PASSWORD);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL("**/admin");
  await page.getByText("Papers published").waitFor();
  await layout(page, "admin dashboard 360", false);
  await shot(page, "admin-dashboard-360");
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const where of ["", "/questions", "/answer-key", "/results", "/config", "/ai"]) {
    await page.goto(`/admin${where}`);
    await page.waitForLoadState("networkidle");
    await layout(page, `admin${where} 1440`, false);
    await shot(page, `admin${where.replace("/", "-")}-1440`);
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/admin/questions");
  for (const [theme, t] of Object.entries(THEMES)) {
    await page.getByLabel("Class & subject").selectOption(t.subject);
    await page.getByLabel("Timer in minutes (empty: default)").fill("90");
    await page.locator("input[type=file]").setInputFiles({ name: `${theme}.csv`, mimeType: "text/csv", buffer: Buffer.from(csv(theme)) });
    const started = Date.now();
    await page.getByRole("button", { name: "Upload paper" }).click();
    const report = page.getByLabel("Upload report");
    await report.getByText(`${t.n} questions saved`).waitFor();
    log(`admin: ${t.n} ${theme} questions uploaded and verified in ${Date.now() - started} ms`);
    await layout(page, "admin upload 360", false);
    await report.scrollIntoViewIfNeeded();
    await shot(page, `admin-upload-${theme}-360`);
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByText("Paper published").waitFor();
  }
  await context.close();
}

// ---------------------------------------------------------------- student
async function start(theme, name, width, height, extra) {
  const s = await open(name, width, height, extra);
  const { page } = s;
  await page.goto("/");
  await page.locator("[data-theme=home]").waitFor();
  if (SHOTS) await page.waitForTimeout(400); // entrance animation
  await shot(page, `${name.replace(/\W+/g, "-")}-start`);
  await page.getByLabel("Full name").fill("E2E Test");
  await page.getByLabel("Standard", { exact: true }).selectOption(THEMES[theme].standard);
  await page.getByLabel("Section").fill("T");
  await page.locator(`#combo option[value="${THEMES[theme].subject}-english"]:not([disabled])`).waitFor({ state: "attached" });
  await page.locator("#combo").selectOption(`${THEMES[theme].subject}-english`);
  await page.locator(`[data-theme=${theme}]`).waitFor(); // the page follows the chosen subject
  await layout(page, `${name} welcome`);
  await shot(page, `${name.replace(/\W+/g, "-")}-welcome`);
  await page.getByRole("button", { name: "Proceed" }).click();
  await page.getByRole("button", { name: /Start Examination/ }).waitFor();
  assert.equal(await page.locator("[data-theme]").getAttribute("data-theme"), theme);
  await layout(page, `${name} instructions`);
  await shot(page, `${name.replace(/\W+/g, "-")}-instructions`);
  await page.getByRole("button", { name: /Start Examination/ }).click();
  await page.getByRole("timer").waitFor();
  return s;
}
const position = (page) => page.locator("main h2").innerText().then((t) => Number(t.match(/Question (\d+)/)[1]));
const item = async (page) => Number((await page.locator("main p").first().innerText()).match(/item (\d+)/)[1]);
const optionButton = (page, k) => page.getByRole("group", { name: "Options" }).getByRole("button").nth("abcd".indexOf(k));

async function widths(theme, width, height) {
  const name = `${theme} ${width}x${height}`;
  const { context, page } = await start(theme, name, width, height);
  const n = THEMES[theme].n;
  const phone = Math.min(width, height) < 600;
  const desktop = width >= 1024;
  await layout(page, `${name} question`);
  await shot(page, `${name.replace(/\W+/g, "-")}-question`);
  if (phone) {
    const looks = await page.getByRole("group", { name: "Options" }).getByRole("button").evaluateAll(async (all) => {
      const { x, y } = all[2].getBoundingClientRect();
      return { looks: all.map((o) => getComputedStyle(o).borderColor + getComputedStyle(o).backgroundColor), x, y };
    });
    await page.mouse.move(looks.x + 20, looks.y + 20);
    await page.waitForTimeout(300);
    const after = await page.getByRole("group", { name: "Options" }).getByRole("button").evaluateAll((all) => all.map((o) => getComputedStyle(o).borderColor + getComputedStyle(o).backgroundColor));
    assert.equal(new Set([...looks.looks, ...after]).size, 1, "no option looks chosen before a tap");
  }
  // options are visible labels a–d in order even when their content is shuffled
  await optionButton(page, "b").click();
  await page.locator(".anim-right, .anim-wrong").first().waitFor();
  await page.waitForTimeout(250);
  await shot(page, `${name.replace(/\W+/g, "-")}-animation`);
  await page.getByText(/Correct answer!|Incorrect\./).waitFor();
  await layout(page, `${name} answered`);
  await shot(page, `${name.replace(/\W+/g, "-")}-answered`);
  const before = await page.locator("main p").first().innerText();
  await page.getByRole("button", { name: "Next question" }).click();
  await page.getByRole("button", { name: "Mark for review" }).click();
  await page.getByRole("button", { name: "Previous question" }).click();
  assert.equal(await page.locator("main p").first().innerText(), before);
  if (!desktop) await page.getByRole("button", { name: /Open question list/ }).click();
  const list = desktop ? page.getByLabel("Question list") : page.getByRole("dialog");
  await list.getByRole("button", { name: "Question 1, answered" }).waitFor();
  await list.getByRole("button", { name: "Question 2, not answered, marked for review" }).waitFor();
  assert.equal(await list.getByRole("button", { name: /^Question \d+,/ }).count(), n);
  await layout(page, `${name} palette`);
  await shot(page, `${name.replace(/\W+/g, "-")}-palette`);
  if (!desktop) {
    await page.goBack(); // Android back closes the sheet, not the exam
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.getByRole("button", { name: /Open question list/ }).click();
  }
  await list.getByRole("button", { name: `Question ${n}, not answered` }).click();
  assert.equal(await position(page), n);
  await page.getByRole("button", { name: "Finish" }).waitFor();
  if (phone) {
    await page.setViewportSize({ width: height, height: width });
    await layout(page, `${name} rotated`);
    assert.equal(await position(page), n);
    await page.setViewportSize({ width, height });
  }
  await page.reload();
  await page.getByRole("timer").waitFor();
  assert.equal(await position(page), n, "refresh keeps the place");
  await page.goBack();
  await page.getByRole("dialog").getByText("Leave the exam?").waitFor();
  await page.getByRole("button", { name: "Stay" }).click();
  await page.getByRole("button", { name: /Submit exam/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByText(`${n - 1} questions have no answer`).waitFor();
  await layout(page, `${name} submit`);
  await shot(page, `${name.replace(/\W+/g, "-")}-submit`);
  await sheet.getByRole("button", { name: "Submit now" }).click();
  await page.getByText("Examination submitted").waitFor();
  assert.equal(await page.locator("[data-theme]").getAttribute("data-theme"), theme);
  await layout(page, `${name} result`);
  await shot(page, `${name.replace(/\W+/g, "-")}-result`);
  await context.close();
  log(`${name}: ok`);
}

/** Every question of the paper, answered through the interface. */
async function fullExam(theme, width, height, slow) {
  const name = `full ${theme}`;
  const { context, page } = await start(theme, name, width, height);
  const n = THEMES[theme].n;
  let setOffline = (offline) => context.setOffline(offline);
  if (slow) {
    // a budget Android phone on a weak mobile network
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    setOffline = async (offline) => {
      await cdp.send("Network.emulateNetworkConditions", { offline, latency: 150, downloadThroughput: 200_000, uploadThroughput: 94_000 });
      await context.setOffline(offline);
      if (!offline) await cdp.send("Network.emulateNetworkConditions", { offline, latency: 150, downloadThroughput: 200_000, uploadThroughput: 94_000 });
    };
    await setOffline(false);
    const began = Date.now();
    await page.reload();
    await page.getByRole("timer").waitFor();
    log(`${name}: reload of a ${n}-question exam on a throttled phone took ${Date.now() - began} ms`);
  }
  const seen = new Set();
  let right = 0;
  const steps = [];
  const offlineAt = Math.floor(n * 0.4);
  for (let i = 1; i <= n; i++) {
    const it = await item(page);
    seen.add(it);
    assert.equal(await page.locator("main p").first().innerText(), text(theme, it));
    const labels = await page.getByRole("group", { name: "Options" }).getByRole("button").allInnerTexts();
    const want = { a: `Alpha ${it}`, b: `Beta, ${it}`, c: `"Gamma" ${it}`, d: `₹ ${it}.50` };
    const correct = labels.findIndex((l) => l.includes(want[ANSWER(it)]));
    assert.ok(correct >= 0 && labels.length === 4 && Object.values(want).every((v) => labels.some((l) => l.includes(v))), `options of ${it}: ${labels}`);
    if (i === offlineAt) {
      page.offline = true;
      await setOffline(true);
    }
    if (i % 10 !== 0) {
      const pick = i % 4 === 0 ? (correct + 1) % 4 : correct;
      if (pick === correct) right++;
      await optionButton(page, "abcd"[pick]).click();
      if (!page.offline && i % 25 === 1) await page.getByText(pick === correct ? "Correct answer!" : /Incorrect\./).waitFor();
    }
    if (i === offlineAt + 5) await page.getByText(/kept on this phone and will be sent/).waitFor();
    if (i === offlineAt + 8) {
      // the app and the exam both live on the phone
      await page.reload();
      await page.getByRole("timer").waitFor();
      assert.equal(await position(page), i, "offline reload keeps the place");
      await page.getByText(/kept on this phone and will be sent/).waitFor();
    }
    if (i === offlineAt + 12) {
      await shot(page, `${name.replace(/\W+/g, "-")}-offline`);
      await setOffline(false);
      await page.getByText(/No connection\./).waitFor({ state: "detached", timeout: 40_000 });
      page.offline = false;
    }
    if (i === Math.floor(n * 0.7)) {
      await page.reload();
      await page.getByRole("timer").waitFor();
      assert.equal(await position(page), i);
    }
    if (i < n) {
      const c = Date.now();
      await page.getByRole("button", { name: "Next question" }).click();
      await page.getByRole("heading", { name: `Question ${i + 1} ` }).waitFor();
      steps.push(Date.now() - c);
    }
  }
  assert.equal(seen.size, n, "every question shown exactly once");
  await page.getByRole("button", { name: "Finish" }).click();
  const skipped = Math.floor(n / 10);
  await page.getByRole("dialog").getByText(`${skipped} questions have no answer`).waitFor();
  // Submit while the connection is down: must recover by itself
  page.offline = true;
  await setOffline(true);
  await page.getByRole("button", { name: "Submit now" }).click();
  await page.getByText(/Not submitted yet/).waitFor();
  await setOffline(false);
  await page.getByText("Examination submitted").waitFor({ timeout: 40_000 });
  page.offline = false;
  const token = await page.evaluate(() => localStorage.getItem("mcq_session_token"));
  const report = await (await page.request.get(`/api/public/session/${token}/report`)).json();
  assert.deepEqual([report.correct, report.unanswered, report.incorrect], [right, skipped, n - skipped - right]);
  await page.getByText(`${report.percentage}%`).first().waitFor();
  await page.getByRole("button", { name: "View full report" }).click();
  await page.getByText(text(theme, 1)).first().waitFor();
  await context.close();
  steps.sort((a, b) => a - b);
  log(`${name}: ${n}/${n} questions correct on screen, score ${report.percentage}% as expected; next question median ${steps[steps.length >> 1]} ms, p95 ${steps[Math.floor(steps.length * 0.95)]} ms`);
}

try {
  if (!SKIP_UPLOAD) await uploadAll();
  let jobs = [
    () => fullExam("acc", 360, 740, false),
    () => fullExam("com", 412, 915, true),
    ...[[360, 640], [375, 667], [390, 844], [412, 915], [430, 932], [740, 360], [820, 1180], [1440, 900]].map(([w, h], i) => () => widths(i % 2 ? "acc" : "com", w, h)),
    ...[[360, 740], [1440, 900], [390, 844]].map(([w, h], i) => () => widths(i === 0 ? "acc" : i === 1 ? "com" : "acc", w, h)),
  ];
  if (PART) {
    const [k, of] = PART.split("/").map(Number);
    jobs = jobs.filter((_, i) => i % of === k - 1);
  }
  const results = [];
  const worker = async () => {
    for (let job; (job = jobs.shift()); ) results.push(await job().then(() => null, (e) => e));
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  for (const e of results.filter(Boolean)) problems.push(`FAILED ${e.stack?.split("\n").slice(0, 6).join(" | ")}`);
} catch (e) {
  problems.push(`FAILED ${e.stack}`);
} finally {
  await browser.close();
}
if (problems.length) {
  console.log(`\n${problems.length} problem(s):\n` + [...new Set(problems)].slice(0, 40).join("\n"));
  process.exit(1);
}
log("all browser checks passed");
