import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GmailMailer } from "@/lib/email/email-service";
import { __resetGmailAuthForTests, __resetGmailHealthForTests, checkGmailHealth, isAuthFailure } from "@/lib/email/gmail-api";
import { tick } from "@/lib/engine/workflow";
import { at, makeDeps, startedEvent } from "../helpers";
import { __setStoreForTests, createMemoryStoreForTests } from "@/lib/database/store";
import { GET as configRoute } from "@/app/api/config/route";
import { GET as portfolioRoute } from "@/app/api/portfolio/route";

/**
 * Mock of Google's TESTING-mode behaviour: a refresh token issued while the consent screen is "External · Testing"
 * stops working after 7 days (invalid_grant). Internal / Production apps do not expire. We verify the app degrades loudly
 * and recovers on its own once the grant is renewed.
 */
const GRANT_DAY0 = Date.UTC(2026, 11, 1);
const day = (n: number) => GRANT_DAY0 + n * 86_400_000;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
let grantRenewedAt: number | null = null;

function stubGoogle() {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (String(url).includes("oauth2.googleapis.com")) {
      const age = (Date.now() - (grantRenewedAt ?? GRANT_DAY0)) / 86_400_000;
      return age >= 7 ? json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400) : json({ access_token: "at", expires_in: 3600 });
    }
    if (String(url).endsWith("/profile")) return json({ emailAddress: "events@example.com" });
    return json({ id: "msg1" });
  }));
}

beforeEach(() => {
  Object.assign(process.env, { GMAIL_USER: "events@example.com", GMAIL_CLIENT_ID: "cid", GMAIL_CLIENT_SECRET: "cs", GMAIL_REFRESH_TOKEN: "rt" });
  grantRenewedAt = null;
  __resetGmailAuthForTests(); __resetGmailHealthForTests();
  vi.useFakeTimers({ toFake: ["Date"] });
  stubGoogle();
});
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals();
  for (const k of ["GMAIL_USER", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"]) delete process.env[k];
});

const req = { to: "g@example.com", subject: "[EV-01] Hi", text: "t", html: "<p>t</p>", idempotencyKey: "k" };

describe("Gmail authorization expiry (Testing-mode mock)", () => {
  it("works on day 6, is rejected from day 7, and says exactly what to do", async () => {
    vi.setSystemTime(day(6));
    expect((await new GmailMailer().send(req)).status).toBe("sent");
    expect((await checkGmailHealth(true)).ok).toBe(true);

    vi.setSystemTime(day(8)); __resetGmailAuthForTests();
    const r = await new GmailMailer().send(req);
    expect(r.status).toBe("failed"); // never throws, never silently succeeds
    expect(r.error).toMatch(/gmail:auth/);
    const h = await checkGmailHealth(true);
    expect(h).toMatchObject({ ok: false, reason: "authorization_expired" });
    expect(h.message).toMatch(/reconnect|expired|revoked/i);
    expect(isAuthFailure(r.error)).toBe(true);
  });

  it("queued invitations are NOT abandoned while the grant is down, and go out once it is renewed", async () => {
    const deps = makeDeps();
    deps.mailer.failFor = () => true;
    deps.mailer.errorText = "Google rejected the OAuth credentials (400 invalid_grant). Re-run npm run gmail:auth.";
    const { state } = await startedEvent({}, "LIVE", deps);
    expect(state.guests.every((g) => g.status === "INVITED")).toBe(true);
    for (let i = 0; i < 8; i++) await tick(state, deps, new Date(at(1 + i))); // far more than the old 3-attempt cap
    expect(state.guests.every((g) => g.status === "INVITED")).toBe(true);
    expect(state.outbound.every((m) => m.status === "failed")).toBe(true);
    expect(state.audit.some((a) => a.type === "email_failed")).toBe(true);

    deps.mailer.failFor = () => false; // host reconnects Gmail
    await tick(state, deps, new Date(at(10)));
    expect(state.guests.every((g) => g.status === "AWAITING_RESPONSE")).toBe(true); // recovered by itself, no manual resend
    expect(state.outbound.filter((m) => m.kind === "INVITATION" && m.status !== "failed")).toHaveLength(4);
    expect(new Set(state.outbound.map((m) => m.idempotencyKey)).size).toBe(state.outbound.length); // still exactly one invitation each
  });

  it("ordinary (non-auth) send failures are still capped at 3 attempts", async () => {
    const deps = makeDeps();
    deps.mailer.failFor = (r) => r.to === "g002@example.com";
    deps.mailer.errorText = "550 mailbox unavailable";
    const { state } = await startedEvent({}, "SIMULATION", deps);
    for (let i = 0; i < 8; i++) await tick(state, deps, new Date(at(1 + i)));
    expect(state.outbound.find((m) => m.to === "g002@example.com")!.attempts).toBe(3);
  });

  it("the dashboard shows the problem: /api/config and the portfolio attention list", async () => {
    __setStoreForTests(createMemoryStoreForTests());
    vi.setSystemTime(day(9)); __resetGmailAuthForTests(); __resetGmailHealthForTests();
    const cfg = await (await configRoute(new Request("http://t/api/config"))).json();
    expect(cfg.gmailHealth.ok).toBe(false);
    expect(cfg.liveReady).toBe(false); // Live mode is not advertised while mail cannot flow
    const port = await (await portfolioRoute(new Request("http://t/api/portfolio"))).json();
    expect(port.attention[0]).toMatchObject({ kind: "gmail", severity: "high" });
    expect(port.attention[0].message).toMatch(/expired|revoked/i);
  });

  it("renewing the grant (new token) restores health without redeploying code", async () => {
    vi.setSystemTime(day(9)); expect((await checkGmailHealth(true)).ok).toBe(false);
    grantRenewedAt = day(9); // host runs npm run gmail:auth → fresh refresh token
    __resetGmailAuthForTests();
    expect((await checkGmailHealth(true)).ok).toBe(true);
    expect((await new GmailMailer().send(req)).status).toBe("sent");
  });

  it("a Google outage (not an auth problem) is reported as 'unreachable', not 'expired'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    vi.setSystemTime(day(1)); __resetGmailAuthForTests();
    const h = await checkGmailHealth(true);
    expect(h.reason).toBe("unreachable");
  });
});
