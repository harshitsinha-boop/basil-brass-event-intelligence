// Captures real screens from the running (key-free, sample-data) app for the video.
import { chromium } from "@playwright/test";
import fs from "node:fs";

const BASE = "http://localhost:3100";
const OUT = "brag-output/work";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: "dark" });
const page = await ctx.newPage();
const settle = async (ms = 1200) => { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(ms); };

// 1. upload + validation (supplied template)
await page.goto(`${BASE}/events/new`);
await page.getByTestId("file-input").setInputFiles("tests/fixtures/BasilBrass_Input_Template.xlsx");
await page.getByTestId("validation-ok").waitFor();
await settle(600);
await page.screenshot({ path: `${OUT}/s-upload.png` });

// 2. event operations (sample event)
await page.goto(`${BASE}/events/EV-DEMO`);
await page.getByTestId("guest-table").waitFor();
await settle();
await page.screenshot({ path: `${OUT}/s-event.png` });

// 3. interpretation card for the headline example
await page.goto(`${BASE}/guest-intelligence?event=EV-DEMO`);
await page.getByTestId("interpretation").first().waitFor();
await settle();
const card = page.getByTestId("interpretation").filter({ hasText: "nut allergy" }).first();
await card.scrollIntoViewIfNeeded();
await card.screenshot({ path: `${OUT}/s-card.png` });
const clarify = page.getByTestId("interpretation").filter({ hasText: "Maybe" }).first();
await clarify.scrollIntoViewIfNeeded();
await clarify.screenshot({ path: `${OUT}/s-card-unclear.png` });
const optout = page.getByTestId("interpretation").filter({ hasText: "remove me" }).first();
await optout.scrollIntoViewIfNeeded();
await optout.screenshot({ path: `${OUT}/s-card-optout.png` });

// 4. capacity planner
await page.goto(`${BASE}/capacity?event=EV-DEMO`);
await page.getByTestId("allocation-order").waitFor();
await settle();
await page.screenshot({ path: `${OUT}/s-capacity.png` });

// 5. dietary
await page.goto(`${BASE}/guest-intelligence?event=EV-DEMO`);
await page.getByRole("tab", { name: "Dietary" }).click();
await settle(900);
await page.screenshot({ path: `${OUT}/s-dietary.png` });

// 6. insights
await page.goto(`${BASE}/insights?event=EV-DEMO`);
await page.getByTestId("risk-score").waitFor();
await settle(1500);
await page.screenshot({ path: `${OUT}/s-insights.png` });

await browser.close();
console.log(fs.readdirSync(OUT).filter((f) => f.endsWith(".png")).join("\n"));
