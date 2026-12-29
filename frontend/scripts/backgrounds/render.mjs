// Renders every background pack from art.mjs to a transparent WebP in
// public/backgrounds/. Run with:  node scripts/backgrounds/render.mjs
// Uses the Chromium that playwright-core already has installed (canvas can
// encode WebP; the ffmpeg build here cannot read SVG).
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ART, svgFor } from "./art.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "..", "public", "backgrounds");
mkdirSync(out, { recursive: true });

// Uses an installed Chromium; set CHROME_PATH to override.
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1248/chrome-win64/chrome.exe`,
});
try {
  const page = await browser.newPage();
  await page.setContent("<!doctype html><html><body></body></html>");
  for (const id of Object.keys(ART)) {
    const b64 = Buffer.from(svgFor(id), "utf8").toString("base64");
    const dataUrl = await page.evaluate(
      (src) =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = 480;
            canvas.height = 480;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, 480, 480); // transparent background is kept
            resolve(canvas.toDataURL("image/webp", 0.86));
          };
          img.onerror = () => reject(new Error("svg failed to load"));
          img.src = src;
        }),
      `data:image/svg+xml;base64,${b64}`
    );
    const bytes = Buffer.from(dataUrl.split(",")[1], "base64");
    if (!dataUrl.startsWith("data:image/webp")) throw new Error(`${id}: browser cannot encode WebP`);
    writeFileSync(join(out, `${id}.webp`), bytes);
    console.log(`${id}.webp  ${(bytes.length / 1024).toFixed(1)} KB`);
  }
} finally {
  await browser.close();
}
