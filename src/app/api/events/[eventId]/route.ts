import { ok, route } from "@/lib/api";
import { getEventFresh, toDto } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const GET = route<{ eventId: string }>(async (_req, { eventId }) => ok({ event: toDto(await getEventFresh(eventId)) }));
