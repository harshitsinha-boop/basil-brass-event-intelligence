// Readable close-ups of the upload validation (valid + invalid). Narrow viewport => large text when shown in the video.
import { chromium } from "@playwright/test";
import * as XLSX from "xlsx";

const bad = (() => {
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([["guest_id", "name", "email", "vip"], ["G1", "Asha Rao", "", "No"], ["G2", "Bilal Khan", "bilal@example.com", "Yes"]]), "Guests");
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"], ["EV-02", "Garden Wedding", 60, "", 15, 45]]), "Event");
  return Buffer.from(XLSX.write(b, { type: "buffer", bookType: "xlsx" }));
})();

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 600, height: 1400 }, deviceScaleFactor: 3, colorScheme: "dark" });
const page = await ctx.newPage();
await page.goto("http://localhost:3100/events/new");
await page.getByTestId("file-input").setInputFiles("tests/fixtures/BasilBrass_Input_Template.xlsx");
const ok = page.getByTestId("validation-ok");
await ok.waitFor();
await page.waitForTimeout(500);
await ok.screenshot({ path: "brag-output/work/s-valid.png" });
await page.getByTestId("file-input").setInputFiles({ name: "garden.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: bad });
const err = page.getByTestId("validation-errors");
await err.waitFor();
await page.waitForTimeout(500);
await err.screenshot({ path: "brag-output/work/s-errors.png" });
await browser.close();
