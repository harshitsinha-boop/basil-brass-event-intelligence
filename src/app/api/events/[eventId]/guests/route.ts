import { ok, route } from "@/lib/api";
import { getEventFresh } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const GET = route<{ eventId: string }>(async (req, { eventId }) => {
  const s = await getEventFresh(eventId);
  const filter = new URL(req.url).searchParams.get("status")?.toUpperCase();
  const guests = filter ? s.guests.filter((g) => g.status === filter) : s.guests;
  return ok({ eventId: s.config.eventId, count: guests.length, guests });
});
