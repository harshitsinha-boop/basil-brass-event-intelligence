import { fail, ok, route } from "@/lib/api";
import { buildFinalReport, getEventFresh } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
/** The report is a pure function of persisted state: GET always reproduces the same text the host was sent. */
export const GET = route<{ eventId: string }>(async (_req, { eventId }) => {
  const s = await getEventFresh(eventId);
  if (s.status !== "CLOSED") return fail(409, "REPORT_NOT_READY", "The RSVP window has not closed yet. Close the event or advance the clock first.");
  const r = buildFinalReport(s, s.closedAt ?? undefined);
  const hostMail = s.outbound.find((m) => m.kind === "FINAL_REPORT");
  return ok({
    eventId: s.config.eventId, subject: r.subject, body: r.body, totalHeadcount: r.totalHeadcount, lines: r.lines, dietary: r.dietary,
    generatedAt: r.generatedAt, sentTo: hostMail?.to ?? null, deliveryStatus: hostMail?.status ?? null,
    escalations: s.escalations.map((e) => ({ guestId: e.guestId, reason: e.reason, subject: `[${s.config.eventId}] ESCALATION [${e.guestId}]` })),
  });
});
