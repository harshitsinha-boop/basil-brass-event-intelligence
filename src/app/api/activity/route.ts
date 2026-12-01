import { ok, route } from "@/lib/api";
import { listEvents } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
/** Cross-event activity feed (audit trail), newest first. */
export const GET = route(async (req) => {
  const limit = Math.min(1000, Number(new URL(req.url).searchParams.get("limit") ?? 300));
  const events = await listEvents();
  const entries = events.flatMap((e) => e.audit.map((a) => ({ ...a, eventId: e.config.eventId, isSample: e.isSample, mode: e.mode })));
  entries.sort((a, b) => b.at.localeCompare(a.at));
  return ok({ entries: entries.slice(0, limit), total: entries.length });
});
