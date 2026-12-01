import { ok, route } from "@/lib/api";
import { getEventFresh } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const GET = route<{ eventId: string }>(async (req, { eventId }) => {
  const s = await getEventFresh(eventId);
  const limit = Math.min(500, Number(new URL(req.url).searchParams.get("limit") ?? 200));
  const messages = s.outbound.map(({ html: _h, ...m }) => m);
  return ok({ eventId: s.config.eventId, audit: [...s.audit].reverse().slice(0, limit), outbound: messages, inbound: s.inbound });
});
