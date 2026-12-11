import { fail, ok, route } from "@/lib/api";
import { getConfig } from "@/lib/config/env";
import { createHash } from "node:crypto";
import { safeEqual } from "@/lib/security/webhook";
import { tickAll } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Token the database scheduler (Supabase pg_cron) presents: sha256(SUPABASE_SERVICE_ROLE_KEY + ":bb-cron-v1").
 * Derived on both sides from a secret each already holds, so no extra secret has to be created or shared and the raw key never travels.
 */
export const derivedCronToken = (serviceRoleKey: string) => createHash("sha256").update(`${serviceRoleKey}:bb-cron-v1`).digest("hex");

async function handle(req: Request) {
  const secret = getConfig().cronSecret;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const auth = req.headers.get("authorization") ?? "";
  if (secret || key) {
    const ok = (!!secret && safeEqual(auth, `Bearer ${secret}`)) || (!!key && safeEqual(auth, `Bearer ${derivedCronToken(key)}`));
    if (!ok) return fail(401, "UNAUTHORIZED", "Invalid cron credentials.");
  } else if (process.env.NODE_ENV === "production") {
    return fail(503, "CRON_NOT_CONFIGURED", "Set CRON_SECRET to enable the scheduler endpoint in production.");
  }
  return ok({ ok: true, ...(await tickAll()) });
}
/** Persistent scheduler heartbeat. Idempotent: jobs are keyed in the database, so extra ticks never duplicate emails. */
export const GET = route(handle, { limit: 0 });
export const POST = route(handle, { limit: 0 });
