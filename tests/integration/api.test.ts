import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { beforeEach, describe, expect, it } from "vitest";
import { __setStoreForTests, createMemoryStoreForTests } from "@/lib/database/store";
import { __setDepsOverride } from "@/lib/services/event-service";
import { RecordingMailer } from "../helpers";
import { classifyHeuristically } from "@/lib/ai/heuristic-classifier";
import { POST as createEvent, GET as listEvents } from "@/app/api/events/route";
import { POST as validate } from "@/app/api/events/validate/route";
import { POST as start } from "@/app/api/events/[eventId]/start/route";
import { POST as replies } from "@/app/api/events/[eventId]/replies/route";
import { POST as advance } from "@/app/api/events/[eventId]/advance-time/route";
import { POST as close } from "@/app/api/events/[eventId]/close/route";
import { GET as report } from "@/app/api/events/[eventId]/report/route";
import { GET as getGuests } from "@/app/api/events/[eventId]/guests/route";
import { GET as capacity } from "@/app/api/events/[eventId]/capacity/route";
import { POST as simulate } from "@/app/api/events/[eventId]/simulate/route";
import { POST as demo, DELETE as demoReset } from "@/app/api/demo/route";
import { GET as cron } from "@/app/api/cron/tick/route";
import { GET as portfolio } from "@/app/api/portfolio/route";
import { GET as configRoute } from "@/app/api/config/route";
import { processInboxBatch } from "@/lib/services/event-service";

const template = fs.readFileSync(path.join(__dirname, "../fixtures/BasilBrass_Input_Template.xlsx"));
const ctx = (eventId: string) => ({ params: Promise.resolve({ eventId }) });
const json = (body: unknown, url = "http://t/api") => new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
function upload(buf: Buffer, name = "roster.xlsx", fields: Record<string, string> = {}, url = "http://t/api/events") {
  const fd = new FormData();
  fd.set("file", new File([new Uint8Array(buf)], name));
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return new Request(url, { method: "POST", body: fd });
}
function workbook(guests: unknown[][], event: unknown[]): Buffer {
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([["guest_id", "name", "email", "vip"], ...guests]), "Guests");
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"], event]), "Event");
  return Buffer.from(XLSX.write(b, { type: "buffer", bookType: "xlsx" }));
}

let mailer: RecordingMailer;
beforeEach(() => {
  __setStoreForTests(createMemoryStoreForTests());
  mailer = new RecordingMailer();
  __setDepsOverride({ mailer });
});

describe("event lifecycle over HTTP", () => {
  it("validates the supplied template without side effects", async () => {
    const res = await validate(upload(template, "t.xlsx", {}, "http://t/api/events/validate"));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.valid).toBe(true);
    expect(j.preview.event.eventId).toBe("EV-01");
    expect(mailer.sent).toHaveLength(0);
    expect((await (await listEvents(new Request("http://t"))).json()).events).toHaveLength(0);
  });

  it("invalid workbook → 422, readable errors, zero emails, nothing persisted (invariant 1)", async () => {
    const bad = workbook([["G1", "A", "", "No"]], ["EV-02", "Dinner", 60, "", 15, 45]);
    const res = await createEvent(upload(bad, "bad.xlsx", { start: "true" }));
    expect(res.status).toBe(422);
    const j = await res.json();
    expect(j.error.code).toBe("INVALID_ROSTER");
    expect(j.error.details.emailsSent).toBe(0);
    expect(j.error.details.errors.map((e: { code: string }) => e.code)).toEqual(expect.arrayContaining(["MISSING_EMAIL", "MISSING_HOST_EMAIL"]));
    expect(j.error.details.errors[0]).toMatchObject({ sheet: expect.any(String), message: expect.any(String), fix: expect.any(String) });
    expect(mailer.sent).toHaveLength(0);
    expect((await (await listEvents(new Request("http://t"))).json()).events).toHaveLength(0);
  });

  it("garbage upload → 4xx JSON, not a crash", async () => {
    const res = await createEvent(upload(Buffer.from("hello"), "x.xlsx"));
    expect(res.status).toBe(415);
    expect((await res.json()).error.code).toBe("FILE_BAD_TYPE");
    const res2 = await createEvent(upload(template, "x.txt"));
    expect(res2.status).toBe(415);
    const res3 = await createEvent(new Request("http://t/api/events", { method: "POST", headers: { "content-type": "text/plain" }, body: "x" }));
    expect(res3.status).toBe(415);
  });

  it("creates, starts, receives replies, advances, closes and serves the report", async () => {
    const wb = workbook([["G001", "Neha Joshi", "neha@example.com", "Yes"], ["G002", "Raj", "raj@example.com", "No"], ["G003", "Sam", "sam@example.com", "No"]], ["EV-77", "Offsite Dinner", 3, "host@example.com", 10, 40]);
    const created = await createEvent(upload(wb));
    expect(created.status).toBe(201);
    expect((await created.json()).event.status).toBe("DRAFT");
    expect(mailer.sent).toHaveLength(0);

    // duplicate creation prevented
    const dup = await createEvent(upload(wb));
    expect(dup.status).toBe(409);

    const started = await start(json({}), ctx("EV-77"));
    expect(started.status).toBe(200);
    expect(mailer.sent.filter((m) => /Invited/.test(m.subject))).toHaveLength(3);
    await start(json({}), ctx("EV-77")); // idempotent
    expect(mailer.sent.filter((m) => /Invited/.test(m.subject))).toHaveLength(3);

    const r1 = await replies(json({ guest_id: "G002", message: "Yes, coming with my wife. I'm vegetarian." }), ctx("EV-77"));
    expect(r1.status).toBe(200);
    expect((await r1.json()).result.classification.plus_ones).toBe(1);
    await replies(json({ from: "sam@example.com", message: "Yes, I'll be there." }), ctx("EV-77"));
    expect((await replies(json({ guest_id: "G001", message: "  " }), ctx("EV-77"))).status).toBe(400);
    expect((await replies(json({ guest_id: "NOPE", message: "Yes" }), ctx("EV-77"))).status).toBe(404);
    expect((await replies(json({ message: "Yes" }), ctx("EV-77"))).status).toBe(400);
    expect((await report(new Request("http://t"), ctx("EV-77"))).status).toBe(409);

    const cap = await (await capacity(new Request("http://t?capacity=10&extra=2,3v"), ctx("EV-77"))).json();
    expect(cap.simulation).toBe(true);
    expect(cap.capacity).toBe(10);

    await advance(json({ minutes: 10 }), ctx("EV-77"));
    expect(mailer.sent.filter((m) => /Reminder/.test(m.subject)).length).toBeGreaterThan(0);
    expect((await advance(json({ minutes: 0 }), ctx("EV-77"))).status).toBe(400);
    const closed = await close(json({}), ctx("EV-77"));
    expect(closed.status).toBe(200);
    const n = mailer.sent.length;
    await close(json({}), ctx("EV-77"));
    expect(mailer.sent.length).toBe(n);

    const rep = await (await report(new Request("http://t"), ctx("EV-77"))).json();
    // capacity 3: VIP G001 never replied → escalated; G002 party of 2 (earliest) + G003 party of 1 = 3 seats
    expect(rep.body).toContain("G001 | NO_REPLY | 0");
    expect(rep.body).toContain("G002 | ATTENDING | 2");
    expect(rep.body).toContain("G003 | ATTENDING | 1");
    expect(rep.body).toContain("TOTAL HEADCOUNT: 3");
    expect(rep.subject).toBe("[EV-77] Final headcount");
    expect(rep.escalations[0].subject).toBe("[EV-77] ESCALATION [G001]");
    expect(mailer.sent.filter((m) => m.subject === "[EV-77] Final headcount")).toHaveLength(1);
    for (const m of mailer.sent) expect(["host@example.com", "neha@example.com", "raj@example.com", "sam@example.com"]).toContain(m.to);

    expect((await replies(json({ guest_id: "G002", message: "Yes!" }), ctx("EV-77"))).status).toBe(409); // after closure
    const g = await (await getGuests(new Request("http://t?status=attending"), ctx("EV-77"))).json();
    expect(g.count).toBe(2);
    expect((await (await portfolio(new Request("http://t"))).json()).events).toHaveLength(1);
  });

  it("JSON input adapter creates events too", async () => {
    const res = await createEvent(json({ start: true, guests: [{ guest_id: "A1", name: "A", email: "a@x.com", vip: "No" }], event: { event_id: "EV-J", event_name: "J", venue_capacity: 5, host_email: "h@x.com", reminder_gap_minutes: 5, rsvp_window_minutes: 20 } }, "http://t/api/events"));
    expect(res.status).toBe(201);
    expect(mailer.sent).toHaveLength(1);
  });

  it("a CLOSED event's ID can be run again; an open one still cannot (409)", async () => {
    const wb = workbook([["G1", "A", "a@x.com", "No"]], ["EV-RE", "Rerun Dinner", 5, "h@x.com", 10, 30]);
    expect((await createEvent(upload(wb))).status).toBe(201);
    expect((await createEvent(upload(wb))).status).toBe(409); // draft: still a duplicate
    await start(json({}), ctx("EV-RE"));
    const dup = await createEvent(upload(wb));
    expect(dup.status).toBe(409); // running: still a duplicate
    expect((await dup.json()).error.message).toMatch(/still collecting/);
    await close(json({}), ctx("EV-RE"));
    const again = await createEvent(upload(wb, "again.xlsx", { start: "true" }));
    expect(again.status).toBe(201); // closed: the ID is free again
    const list = (await (await listEvents(new Request("http://t"))).json()).events.map((e: { eventId: string }) => e.eventId);
    expect(list).toContain("EV-RE");
    expect(list.some((id: string) => id.startsWith("EV-RE~archived-"))).toBe(true); // history is kept
    expect((await (await getGuests(new Request("http://t"), ctx("EV-RE"))).json()).guests[0].status).toBe("AWAITING_RESPONSE"); // the new run, not the old one
  });

  it("unknown event → 404 with structured error", async () => {
    const res = await report(new Request("http://t"), ctx("NOPE"));
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("NOT_FOUND");
  });

  it("LIVE mode is refused with a clear configuration message when keys are missing", async () => {
    const res = await createEvent(upload(template, "t.xlsx", { mode: "LIVE" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("LIVE_NOT_CONFIGURED");
  });

  it("database failure is reported, not swallowed (invariant 26)", async () => {
    const store = createMemoryStoreForTests();
    __setStoreForTests(store);
    await createEvent(upload(template));
    store.save = async () => { throw new Error("connection refused"); };
    const res = await start(json({}), ctx("EV-01"));
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("INTERNAL_ERROR");
  });
});

describe("simulation endpoints & demo", () => {
  it("scenarios, autofill, reminders and isolation of demo data", async () => {
    await createEvent(upload(workbook([["G1", "A", "a@x.com", "No"], ["G2", "B", "b@x.com", "No"], ["G3", "C", "c@x.com", "No"]], ["EV-S", "S", 10, "h@x.com", 10, 40]), "s.xlsx", { start: "true" }));
    const one = await simulate(json({ action: "scenario", guest_id: "G1", scenario_id: "wife" }), ctx("EV-S"));
    expect((await one.json()).event.guests[0].plusOnes).toBe(1);
    expect((await simulate(json({ action: "scenario", guest_id: "G1", scenario_id: "nope" }), ctx("EV-S"))).status).toBe(404);
    const rem = await simulate(json({ action: "trigger_reminders" }), ctx("EV-S"));
    expect(rem.status).toBe(200);
    const fill = await (await simulate(json({ action: "autofill", seed: 1 }), ctx("EV-S"))).json();
    expect(fill.applied).toBeDefined();

    const d = await demo(json({ stage: "full" }));
    expect(d.status).toBe(201);
    const ev = (await d.json()).event;
    expect(ev.isSample).toBe(true);
    expect(ev.status).toBe("CLOSED");
    const total = ev.allocation.allocations.reduce((s: number, a: { allocatedSeats: number }) => s + a.allocatedSeats, 0);
    expect(total).toBeLessThanOrEqual(21);
    expect(ev.report.body).toMatch(/TOTAL HEADCOUNT: \d+/);
    expect(ev.escalations.map((e: { guestId: string }) => e.guestId).sort()).toEqual(["G004", "G009"]);
    expect(ev.allocation.allocations.some((a: { decision: string }) => a.decision === "WAITLISTED")).toBe(true);
    expect(ev.guests.find((g: { guestId: string }) => g.guestId === "G011").status).toBe("DO_NOT_CONTACT");
    expect(ev.guests.every((g: { reminderCount: number; clarificationCount: number }) => g.reminderCount <= 2 && g.clarificationCount <= 1)).toBe(true);

    const reset = await (await demoReset(new Request("http://t", { method: "DELETE" }))).json();
    expect(reset.removed).toBe(1);
    const left = (await (await listEvents(new Request("http://t"))).json()).events;
    expect(left.map((e: { eventId: string }) => e.eventId)).toEqual(["EV-S"]); // real event untouched
  });

  it("demo refuses to overwrite a real event that has the demo id", async () => {
    await createEvent(upload(workbook([["G1", "A", "a@x.com", "No"]], ["EV-DEMO", "Real", 10, "h@x.com", 10, 40])));
    const res = await demo(json({ stage: "full" }));
    expect(res.status).toBe(409);
  });

  it("interactive demo leaves the window open", async () => {
    const ev = (await (await demo(json({ stage: "interactive" }))).json()).event;
    expect(ev.status).toBe("RUNNING");
  });
});

describe("inbound Gmail replies & cron", () => {
  const mail = (over: Record<string, unknown> = {}) => ({ uid: "1", receivedAt: new Date().toISOString(), messageId: "<m1@mail.example.com>", from: "Neha Joshi <neha.joshi@example.com>", to: ["events.team+EV-01.G001@gmail.com"], subject: "Re: [EV-01] You're Invited", text: "Yes, I'll be there with my husband.\n\nOn Mon wrote:\n> old", ...over });

  it("applies replies by sender address, de-duplicates by Message-ID, rejects spoofs and unknown events", async () => {
    __setDepsOverride({ mailer, classify: async (m: string) => ({ classification: classifyHeuristically(m), source: "gemini" as const }) });
    await createEvent(upload(template, "t.xlsx", { start: "true" }));
    const store = await (await import("@/lib/database/store")).getStore();
    const s = (await store.get("EV-01"))!;
    s.mode = "LIVE"; // exercise the inbound path (creating LIVE events needs real credentials)
    await store.save(s);

    const a = await processInboxBatch([mail()]);
    const b = await processInboxBatch([mail()]); // same Message-ID delivered again
    expect(a.outcomes[0].outcome).toBe("PROCESSED");
    expect(b.outcomes[0].outcome).toBe("DUPLICATE");
    const after = (await store.get("EV-01"))!;
    expect(after.guests[0]).toMatchObject({ status: "ATTENDING", plusOnes: 1 });
    expect(after.inbound).toHaveLength(1);
    expect(after.inbound[0].body).not.toContain("old"); // quoted history stripped

    const spoof = await processInboxBatch([mail({ uid: "2", messageId: "<m2@x>", from: "evil@example.com" })]);
    expect(spoof.outcomes[0].outcome).toBe("UNKNOWN_SENDER");
    const unk = await processInboxBatch([mail({ uid: "3", messageId: "<m3@x>", subject: "[EV-404] hi", to: ["events.team@gmail.com"], from: "x@y.com" })]);
    expect(unk.outcomes[0].outcome).toBe("UNKNOWN_EVENT");
    expect(unk.done).toEqual(["3"]);
  });

  it("uses Gmail's received time: a reply that arrived inside the window counts even if it is read later, and reply order follows arrival, not processing", async () => {
    __setDepsOverride({ mailer, classify: async (m: string) => ({ classification: classifyHeuristically(m), source: "gemini" as const }) });
    const wb = workbook([["A1", "Asha", "asha@example.com", "No"], ["A2", "Bilal", "bilal@example.com", "No"], ["A3", "Chitra", "chitra@example.com", "No"]], ["EV-ORD", "Order Dinner", 3, "host@example.com", 10, 60]);
    await createEvent(upload(wb, "o.xlsx", { start: "true" }));
    const store = await (await import("@/lib/database/store")).getStore();
    const s = (await store.get("EV-ORD"))!; s.mode = "LIVE"; await store.save(s);
    const started = Date.parse(s.startedAt!);
    const at = (min: number) => new Date(started + min * 60_000).toISOString();
    const m = (guest: string, min: number, id: string) => ({ uid: id, messageId: `<${id}@x>`, receivedAt: at(min), from: `${guest}@example.com`, to: [`events+EV-ORD.${guest.toUpperCase().replace("ASHA", "A1").replace("BILAL", "A2").replace("CHITRA", "A3")}@gmail.com`], subject: "Re: [EV-ORD] You're Invited", text: "Yes, I'll be there." });
    // Gmail returns newest first: Chitra (minute 9) listed before Asha (minute 2)
    await processInboxBatch([m("chitra", 9, "c"), m("bilal", 5, "b"), m("asha", 2, "a")]);
    const after = (await store.get("EV-ORD"))!;
    const ts = Object.fromEntries(after.guests.map((g) => [g.guestId, g.confirmedAt]));
    expect(ts.A1! < ts.A2! && ts.A2! < ts.A3!).toBe(true); // arrival order preserved
    expect(ts.A1).toBe(at(2));
    // a reply that Gmail received at minute 30 (inside the 60-minute window) but is only read now is still applied
    const late = (await store.get("EV-ORD"))!; late.guests[0].status = "AWAITING_RESPONSE"; late.guests[0].confirmedAt = null; await store.save(late);
    const r = await processInboxBatch([m("asha", 30, "a2")]);
    expect(r.outcomes[0].outcome).toBe("PROCESSED");
  });

  it("a reply received before this run started (answering an earlier run with the same ID) is ignored", async () => {
    __setDepsOverride({ mailer, classify: async (m: string) => ({ classification: classifyHeuristically(m), source: "gemini" as const }) });
    await createEvent(upload(workbook([["A1", "Asha", "asha@example.com", "No"]], ["EV-STALE", "Stale Dinner", 3, "host@example.com", 10, 60]), "s.xlsx", { start: "true" }));
    const store = await (await import("@/lib/database/store")).getStore();
    const s = (await store.get("EV-STALE"))!; s.mode = "LIVE"; await store.save(s);
    const before = new Date(Date.parse(s.startedAt!) - 3_600_000).toISOString();
    const r = await processInboxBatch([{ uid: "s1", receivedAt: before, messageId: "<stale@x>", from: "asha@example.com", to: ["events+EV-STALE.A1@gmail.com"], subject: "Re: [EV-STALE] You're Invited", text: "Yes, I'll be there." }]);
    expect(r.outcomes[0].outcome).toBe("NO_CHANGE");
    expect((await store.get("EV-STALE"))!.guests[0].status).toBe("AWAITING_RESPONSE");
  });

  it("records bounce notices against the outbound email", async () => {
    await createEvent(upload(template, "t.xlsx", { start: "true" }));
    const store = await (await import("@/lib/database/store")).getStore();
    const s = (await store.get("EV-01"))!;
    s.mode = "LIVE";
    s.outbound[0].status = "sent";
    await store.save(s);
    const r = await processInboxBatch([{ uid: "9", receivedAt: new Date().toISOString(), messageId: "<b@x>", from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", to: ["events.team@gmail.com"], subject: "Delivery Status Notification (Failure)", text: "Your message wasn't delivered to neha.joshi@example.com" }]);
    expect(r.outcomes[0].outcome).toBe("BOUNCE_RECORDED");
    expect((await store.get("EV-01"))!.outbound[0].status).toBe("bounced");
  });

  it("cron endpoint is protected by CRON_SECRET", async () => {
    process.env.CRON_SECRET = "s3cret";
    try {
      expect((await cron(new Request("http://t/api/cron/tick"))).status).toBe(401);
      const ok = await cron(new Request("http://t/api/cron/tick", { headers: { authorization: "Bearer s3cret" } }));
      expect(ok.status).toBe(200);
    } finally {
      delete process.env.CRON_SECRET;
    }
  });

  it("cron endpoint also accepts the token derived from the Supabase key (database scheduler)", async () => {
    const { createHash } = await import("node:crypto");
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key-for-test";
    try {
      const token = createHash("sha256").update("service-key-for-test:bb-cron-v1").digest("hex");
      expect((await cron(new Request("http://t/api/cron/tick", { headers: { authorization: `Bearer ${token}` } }))).status).toBe(200);
      expect((await cron(new Request("http://t/api/cron/tick", { headers: { authorization: "Bearer service-key-for-test" } }))).status).toBe(401); // the raw key is not a credential
      expect((await cron(new Request("http://t/api/cron/tick"))).status).toBe(401);
    } finally {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
  });

  it("config endpoint never leaks secret values", async () => {
    process.env.GEMINI_API_KEY = "AIza-super-secret-value";
    try {
      const text = await (await configRoute(new Request("http://t"))).text();
      expect(text).not.toContain("AIza-super-secret-value");
      expect(JSON.parse(text).features.aiInterpretation).toBe(true);
    } finally {
      delete process.env.GEMINI_API_KEY;
    }
  });
});
