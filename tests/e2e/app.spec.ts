import path from "node:path";
import { expect, test } from "@playwright/test";
import { workbookBuffer, XLSX_MIME } from "./helpers";

const TEMPLATE = path.join(__dirname, "../fixtures/BasilBrass_Input_Template.xlsx");

test("landing page shows the wedding hero and routes into the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Every guest accounted for.");
  await expect(page.getByText("Weddings & celebrations · Pune")).toBeVisible();
  await expect(page.getByText("sample data").first()).toBeVisible(); // demo card is labelled as sample
  await expect(page.getByRole("link", { name: "Create an event" })).toHaveAttribute("href", "/events/new");
  await page.getByRole("link", { name: "See it in action" }).click();
  await expect(page).toHaveURL(/command-centre/);
});

test("Command Centre loads in simulation mode with full navigation", async ({ page }) => {
  await page.goto("/command-centre");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.locator("main").getByText("SIMULATION MODE")).toBeVisible();
  await expect(page.getByRole("button", { name: /Run Demo Scenario/ }).first()).toBeVisible();
  for (const name of ["Events", "Guest Intelligence", "Capacity Planner", "Insights", "Activity Log", "Settings"]) await expect(page.getByRole("link", { name }).first()).toBeVisible();
});

test("landing mobile menu opens, lists working links and closes", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Toggle menu" }).click();
  await expect(page.getByRole("link", { name: "Insights" }).last()).toBeVisible();
  await page.getByRole("link", { name: "Events" }).last().click();
  await expect(page).toHaveURL(/\/events$/);
});

test("an invalid workbook is rejected with readable errors and cannot be started", async ({ page }) => {
  await page.goto("/events/new");
  const bad = workbookBuffer([["G1", "No Email", "", "No"], ["G1", "Dup", "x@example.com", "No"]], ["EV-BAD", "Bad Event", 0, "", 15, 45]);
  await page.getByTestId("file-input").setInputFiles({ name: "bad.xlsx", mimeType: XLSX_MIME, buffer: bad });
  const errors = page.getByTestId("validation-errors");
  await expect(errors).toBeVisible();
  await expect(errors).toContainText("nothing will be sent");
  await expect(errors).toContainText("email is missing");
  await expect(errors).toContainText("host_email is missing");
  await expect(errors).toContainText("How to fix");
  await expect(page.getByTestId("create-start")).toBeDisabled();
  await expect(page.getByTestId("confirm-checkbox")).toBeDisabled();
});

test("non-Excel files are rejected safely", async ({ page }) => {
  await page.goto("/events/new");
  await page.getByTestId("file-input").setInputFiles({ name: "notes.xlsx", mimeType: XLSX_MIME, buffer: Buffer.from("definitely not a workbook") });
  await expect(page.getByRole("alert").first()).toContainText(/not a valid Excel/i);
  await expect(page.getByTestId("create-start")).toBeDisabled();
});

test("supplied template → validate → confirm → start → simulate replies → close → final report", async ({ page }) => {
  await page.goto("/events/new");
  await page.getByTestId("file-input").setInputFiles(TEMPLATE);
  await expect(page.getByTestId("validation-ok")).toContainText("Annual Client Dinner");
  await expect(page.getByTestId("validation-ok")).toContainText("EV-01");
  await expect(page.getByTestId("create-start")).toBeDisabled(); // needs explicit confirmation
  await page.getByTestId("confirm-checkbox").check();
  await page.getByTestId("create-start").click();

  await expect(page).toHaveURL(/\/events\/EV-01/);
  await expect(page.getByRole("heading", { name: "Annual Client Dinner" })).toBeVisible();
  await expect(page.getByTestId("guest-row-G001")).toContainText("Awaiting reply");

  await page.getByRole("tab", { name: "Simulated inbox" }).click();
  await page.getByTestId("advance-15").click(); // reminder gap is 15 minutes → first reminder fires for the silent guest
  await page.getByRole("tab", { name: /Communications/ }).click();
  await expect(page.getByText("[EV-01] Reminder — Annual Client Dinner")).toBeVisible();

  await page.getByRole("tab", { name: "Simulated inbox" }).click();
  await page.getByTestId("sim-custom").fill("Absolutely! My wife will join me. I'm vegetarian, but she has a nut allergy.");
  await page.getByTestId("sim-send").click();
  await expect(page.getByTestId("sim-result")).toContainText("attending");
  await expect(page.getByTestId("sim-result")).toContainText("Attendance confirmed");

  await page.getByTestId("close-event").click();
  await expect(page.getByTestId("report-subject")).toHaveText("[EV-01] Final headcount");
  const body = page.getByTestId("report-body");
  await expect(body).toContainText("G001 | ATTENDING | 2");
  await expect(body).toContainText("TOTAL HEADCOUNT: 2");
  await expect(body).toContainText("DIETARY SUMMARY:");
  await expect(body).toContainText("Allergies: 1");
});

test("guest side panel and filters", async ({ page }) => {
  const wb = workbookBuffer([["A1", "Asha Rao", "asha@example.com", "Yes"], ["A2", "Bilal Khan", "bilal@example.com", "No"]], ["EV-PANEL", "Panel Dinner", 10, "host@example.com", 10, 30]);
  await page.goto("/events/new");
  await page.getByTestId("file-input").setInputFiles({ name: "panel.xlsx", mimeType: XLSX_MIME, buffer: wb });
  await page.getByTestId("confirm-checkbox").check();
  await page.getByTestId("create-start").click();
  await expect(page).toHaveURL(/EV-PANEL/);
  await page.getByRole("button", { name: /^VIP/ }).click();
  await expect(page.getByTestId("guest-row-A1")).toBeVisible();
  await expect(page.getByTestId("guest-row-A2")).toHaveCount(0);
  await page.getByTestId("guest-row-A1").click();
  await expect(page.getByRole("dialog")).toContainText("Asha Rao");
  await expect(page.getByRole("dialog")).toContainText("[EV-PANEL] You're Invited");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Run Demo Scenario produces a labelled sample event, report, insights and resets cleanly", async ({ page }) => {
  await page.goto("/command-centre");
  await page.getByRole("button", { name: /Run Demo Scenario/ }).first().click();
  await expect(page).toHaveURL(/EV-DEMO/, { timeout: 30_000 });
  await expect(page.getByText("Sample").first()).toBeVisible();
  await page.getByRole("tab", { name: "Final report" }).click();
  await expect(page.getByTestId("report-body")).toContainText(/TOTAL HEADCOUNT: \d+/);
  await expect(page.getByTestId("report-body")).toContainText("WAITLISTED");
  await expect(page.getByText("[EV-DEMO] ESCALATION [G004]")).toBeVisible();

  await page.goto("/capacity?event=EV-DEMO");
  await expect(page.getByTestId("allocation-order")).toContainText("VIP party seated first");
  await page.getByTestId("whatif-capacity").fill("30");
  await expect(page.getByTestId("whatif-result")).toBeVisible();

  await page.goto("/insights?event=EV-DEMO");
  await expect(page.getByTestId("risk-score")).toBeVisible();
  await expect(page.getByTestId("risk-reason")).not.toBeEmpty();
  await expect(page.getByText("No savings are claimed").first()).toBeVisible();

  await page.goto("/guest-intelligence?event=EV-DEMO");
  await expect(page.getByTestId("interpretation").first()).toBeVisible();
  await page.getByRole("tab", { name: "Try a message" }).click();
  await page.getByTestId("playground-input").fill("Maybe. I'll let you know.");
  await page.getByTestId("playground-run").click();
  await expect(page.getByTestId("interpretation")).toContainText("Unclear");

  await page.goto("/settings");
  await expect(page.getByTestId("integration-gemini")).toContainText("Not set");
  await page.getByRole("button", { name: /Reset demo data/ }).click();
  await expect(page.getByText(/Removed 1 sample/)).toBeVisible();
});

test("mobile layout has no horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const url of ["/", "/command-centre", "/events/new", "/settings"]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test("API contract: validate → create → start → reply → close → report", async ({ request }) => {
  const wb = workbookBuffer([["X1", "Xavier", "x1@example.com", "No"]], ["EV-API", "API Dinner", 5, "host@example.com", 10, 30]);
  const bad = await request.post("/api/events/validate", { multipart: { file: { name: "a.xlsx", mimeType: XLSX_MIME, buffer: Buffer.from("junk") } } });
  expect(bad.status()).toBe(415);
  const created = await request.post("/api/events?mode=SIMULATION&start=true", { multipart: { file: { name: "a.xlsx", mimeType: XLSX_MIME, buffer: wb } } });
  expect(created.status()).toBe(201);
  expect((await request.post("/api/events", { multipart: { file: { name: "a.xlsx", mimeType: XLSX_MIME, buffer: wb } } })).status()).toBe(409);
  const reply = await request.post("/api/events/EV-API/replies", { data: { guest_id: "X1", message: "Yes, I'll bring my spouse." } });
  expect(reply.status()).toBe(200);
  const closed = await request.post("/api/events/EV-API/close");
  expect(closed.status()).toBe(200);
  const report = await (await request.get("/api/events/EV-API/report")).json();
  expect(report.body).toContain("X1 | ATTENDING | 2");
  expect(report.subject).toBe("[EV-API] Final headcount");
});

test("mobile: event, capacity, insights, guest intelligence and activity pages do not overflow", async ({ page, request }) => {
  expect((await request.post("/api/demo", { data: { stage: "full" } })).status()).toBe(201);
  await page.setViewportSize({ width: 375, height: 800 });
  for (const url of ["/events/EV-DEMO", "/capacity?event=EV-DEMO", "/insights?event=EV-DEMO", "/guest-intelligence?event=EV-DEMO", "/activity", "/events"]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, url).toBeLessThanOrEqual(1);
  }
});
