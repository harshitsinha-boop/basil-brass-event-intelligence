import { ok, readJson, route } from "@/lib/api";
import { replyInputSchema } from "@/lib/types/schemas";
import { submitReply, toDto } from "@/lib/services/event-service";
import { EngineError } from "@/lib/engine/workflow";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Submit a guest reply (simulation inbox, or a machine-driven test). Identify the guest by guest_id and/or from (email).
 * When both are given they must agree. Optional received_at (ISO) lets tests control ordering deterministically.
 */
export const POST = route<{ eventId: string }>(async (req, { eventId }) => {
  const body = replyInputSchema.parse(await readJson(req));
  if (!body.guest_id && !body.from) throw new EngineError("Provide guest_id or from.", "NO_SENDER", 400);
  if (!body.message.trim()) throw new EngineError("The reply message is empty.", "EMPTY_MESSAGE", 400);
  if (body.message.length > 10_000) throw new EngineError("The reply is too long (10,000 characters max).", "MESSAGE_TOO_LONG", 413);
  const { result, state } = await submitReply(eventId, { guestId: body.guest_id, from: body.from, message: body.message, receivedAt: body.received_at });
  const status = result.code === "UNKNOWN_SENDER" ? 404 : result.code === "CLOSED" ? 409 : 200;
  return ok({ result: { code: result.code, message: result.message, guestId: result.guestId ?? null, classification: result.inbound?.classification ?? null, source: result.inbound?.classifierSource ?? null }, event: toDto(state) }, status);
}, { limit: 300, name: "replies" });
