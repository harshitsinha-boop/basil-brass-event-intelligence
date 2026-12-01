// Renders composition.html to PNG frames. Every frame is a pure function of time (window.renderAt(t)).
// Usage: node video/render.mjs [--stills t1,t2,...] [--out dir]
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const stillsArg = args.indexOf("--stills") >= 0 ? args[args.indexOf("--stills") + 1] : null;
const from = args.indexOf("--from") >= 0 ? Number(args[args.indexOf("--from") + 1]) : 0;
const to = args.indexOf("--to") >= 0 ? Number(args[args.indexOf("--to") + 1]) : Infinity;
const outDir = args.indexOf("--out") >= 0 ? args[args.indexOf("--out") + 1] : "brag-output/work/frames";
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(path.resolve("video/composition.html")).href);
await page.waitForFunction(() => window.READY === true);
await page.evaluate(() => document.fonts.ready);
await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));

const { TOTAL, FPS } = await page.evaluate(() => ({ TOTAL: window.TOTAL, FPS: window.FPS }));
if (stillsArg) {
  for (const t of stillsArg.split(",").map(Number)) {
    await page.evaluate((x) => window.renderAt(x), t);
    await page.screenshot({ path: path.join(outDir, `still-${t.toFixed(2)}.png`) });
  }
  console.log("stills done; total duration", TOTAL.toFixed(3));
} else {
  const frames = Math.round(TOTAL * FPS);
  for (let f = from; f < Math.min(frames, to); f++) {
    await page.evaluate((x) => window.renderAt(x), f / FPS);
    await page.screenshot({ path: path.join(outDir, `f-${String(f).padStart(5, "0")}.png`) });
    if (f % 150 === 0) console.log(`frame ${f}/${frames}`);
  }
  console.log("rendered", frames, "frames, duration", TOTAL.toFixed(3));
}
await browser.close();
