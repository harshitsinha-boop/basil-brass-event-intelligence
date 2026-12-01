import { ok, route } from "@/lib/api";
import { readRosterRequest } from "@/lib/services/request";
import { validateInput } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";

/** POST multipart (file=<xlsx>) or JSON ({event, guests}). Validation only: nothing is persisted or sent. */
export const POST = route(async (req) => {
  const input = await readRosterRequest(req);
  const { validation } = validateInput(input.roster);
  return ok({ valid: validation.ok, errors: validation.errors, warnings: validation.warnings, summary: validation.summary, preview: validation.roster ? { event: validation.roster.config, guests: validation.roster.guests.slice(0, 200) } : null }, validation.ok ? 200 : 422);
}, { limit: 40, name: "validate" });
