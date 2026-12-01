import { describe, expect, it } from "vitest";
import { dietaryOverview, eventMetrics, financialImpact, riskScore, attentionItems } from "@/lib/analytics/metrics";
import { isRelevant } from "@/lib/email/gmail-inbound";
import { safeEqual } from "@/lib/security/webhook";
import { bouncedRecipients, extractEventIdFromSubject, isBounce, parseReplyToken, parseSender, stripQuotedReply } from "@/lib/email/inbound";
import { closeEvent } from "@/lib/engine/workflow";
import { at, reply, startedEvent } from "../helpers";

describe("risk engine", () => {
  it("is transparent, bounded 0–100 and explains itself", async () => {
    const { state } = await startedEvent();
    const r = riskScore(state);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(100);
    expect(r.components.reduce((s, c) => s + c.weight, 0)).toBe(100);
    expect(r.category).toBe("HIGH"); // everyone unanswered, 2 of 2 VIPs silent
    expect(r.reason).toMatch(/2 VIPs have not responded/);
    expect(r.reason).toMatch(/4 guests remain unconfirmed/);
  });
  it("drops to LOW when everyone has answered clearly", async () => {
    const { state, deps } = await startedEvent();
    for (const [i, id] of ["G001", "G002", "G003", "G004"].entries()) await reply(state, deps, id, "Yes, I'll be there.", i + 1);
    const r = riskScore(state);
    expect(r.category).toBe("LOW");
    expect(r.score).toBeLessThan(25);
  });
  it("is deterministic and moves with each factor", async () => {
    const { state, deps } = await startedEvent({ capacity: 3 });
    const base = riskScore(state).score;
    expect(riskScore(state).score).toBe(base);
    await reply(state, deps, "G002", "Yes, bringing my wife and two kids", 1);
    expect(riskScore(state).components.find((c) => c.key === "capacity")!.points).toBeGreaterThan(0);
  });
  it("counts failed emails", async () => {
    const { state } = await startedEvent();
    state.outbound[0].status = "failed";
    expect(riskScore(state).components.find((c) => c.key === "comms")!.points).toBeGreaterThan(0);
  });
});

describe("financial impact", () => {
  it("separates historical context from estimates and claims no savings", async () => {
    const { state } = await startedEvent();
    const f = financialImpact([state]);
    expect(f.historical).toMatchObject({ min: 40000, max: 60000 });
    expect(f.calculated.eventsProcessed).toBe(1);
    expect(f.calculated.eventsRequiringAttention).toBe(1);
    expect(f.estimate.exposureMin).toBe(40000);
    expect(f.estimate.exposureMax).toBe(60000);
    expect(f.disclaimer).toMatch(/No savings are claimed/);
  });
  it("prefers real events over sample data", async () => {
    const a = (await startedEvent()).state;
    const b = (await startedEvent()).state;
    b.isSample = true;
    expect(financialImpact([a, b]).calculated.eventsProcessed).toBe(1);
  });
});

describe("metrics & dietary overview", () => {
  it("derives metrics from state", async () => {
    const { state, deps } = await startedEvent({ capacity: 10 });
    await reply(state, deps, "G002", "Coming with my wife. I'm vegan, she has a nut allergy.", 1);
    await reply(state, deps, "G003", "Maybe", 2);
    const m = eventMetrics(state);
    expect(m).toMatchObject({ total: 4, attendingGuests: 1, confirmedSeats: 2, clarification: 1, pending: 2, invitationsSent: 4, clarificationsSent: 1, remainingSeats: 8, projected: true });
    expect(m.vipAttention).toBe(2);
    const d = dietaryOverview(state);
    expect(d.admitted.find((g) => g.category === "Allergies")!.entries[0]).toMatchObject({ person: "plus_one", requirement: "nut allergy" });
    expect(d.allergyAlerts).toHaveLength(1);
  });
  it("lists attention items", async () => {
    const { state, deps } = await startedEvent();
    await reply(state, deps, "G002", "maybe", 1);
    const items = attentionItems([state]);
    expect(items.some((i) => i.kind === "vip")).toBe(true);
    expect(items.some((i) => i.kind === "ambiguous")).toBe(true);
  });
  it("after closure, escalations remain visible", async () => {
    const { state, deps } = await startedEvent();
    await closeEvent(state, deps, at(40));
    expect(attentionItems([state]).some((i) => i.kind === "escalation")).toBe(true);
  });
});

describe("inbound email parsing (Gmail)", () => {
  it("parses event tags, plus-address tokens and senders", () => {
    expect(extractEventIdFromSubject("Re: [EV-01] You're Invited — Annual Client Dinner")).toBe("EV-01");
    expect(extractEventIdFromSubject("no tag")).toBeNull();
    expect(parseReplyToken("events.team+EV-01.G001@gmail.com")).toEqual({ eventId: "EV-01", guestId: "G001" });
    expect(parseReplyToken("hello@gmail.com")).toBeNull();
    expect(parseSender("Neha Joshi <Neha.Joshi@Example.com>")).toBe("neha.joshi@example.com");
  });
  it("only touches mail that belongs to us", () => {
    expect(isRelevant({ from: "a@x.com", to: ["me@gmail.com"], subject: "Re: [EV-01] You're Invited" })).toBe(true);
    expect(isRelevant({ from: "a@x.com", to: ["me+EV-01.G1@gmail.com"], subject: "hi" })).toBe(true);
    expect(isRelevant({ from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", to: ["me@gmail.com"], subject: "Delivery Status Notification" })).toBe(true);
    expect(isRelevant({ from: "newsletter@shop.com", to: ["me@gmail.com"], subject: "Sale!" })).toBe(false);
  });
  it("detects bounces and the failed recipient", () => {
    expect(isBounce("mailer-daemon@googlemail.com")).toBe(true);
    expect(bouncedRecipients("Your message wasn't delivered to Nobody@Example.com because the address couldn't be found")).toContain("nobody@example.com");
  });
  it("strips quoted history", () => {
    const t = "Yes, I'll be there with my wife.\n\nOn Mon, 1 Dec 2026 at 10:00, Basil & Brass <x@y.com> wrote:\n> Will you be attending?\n> Are you bringing anyone?";
    expect(stripQuotedReply(t)).toBe("Yes, I'll be there with my wife.");
  });
  it("strips Gmail's wrapped attribution line with a narrow no-break space", () => {
    const t = "Maybe, I'll let you know.\n\n\n\nOn Tue, Dec 1, 2026 at 3:44\u202fPM Basil & Brass <harshit_sinha@pg27.mesaschool.co>\nwrote:\n\n> Dear Harshit, we would be delighted to host you.\n> 1. Will you be attending?";
    expect(stripQuotedReply(t)).toBe("Maybe, I'll let you know.");
    expect(stripQuotedReply("Yes!\n\n-----Original Message-----\nFrom: a@b.com")).toBe("Yes!");
    expect(stripQuotedReply("Yes!\nFrom: Basil <x@y.com>\nSent: Monday\nTo: me")).toBe("Yes!");
    expect(stripQuotedReply("I will be on holiday but happy to come.")).toBe("I will be on holiday but happy to come.");
  });
  it("compares secrets in constant time", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});
