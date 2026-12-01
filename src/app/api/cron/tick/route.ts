import { fail, ok, route } from "@/lib/api";
import { getConfig } from "@/lib/config/env";
import { safeEqual } from "@/lib/security/webhook";
import { tickAll } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: Request) {
  const secret = getConfig().cronSecret;
  const auth = req.headers.get("authorization") ?? "";
  if (secret) {
    if (!safeEqual(auth, `Bearer ${secret}`)) return fail(401, "UNAUTHORIZED", "Invalid cron credentials.");
  } else if (process.env.NODE_ENV === "production") {
    return fail(503, "CRON_NOT_CONFIGURED", "Set CRON_SECRET to enable the scheduler endpoint in production.");
  }
  return ok({ ok: true, ...(await tickAll()) });
}
/** Persistent scheduler heartbeat. Idempotent: jobs are keyed in the database, so extra ticks never duplicate emails. */
export const GET = route(handle, { limit: 0 });
export const POST = route(handle, { limit: 0 });
