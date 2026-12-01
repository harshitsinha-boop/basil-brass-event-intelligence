import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { DuplicateEventError, VersionConflictError } from "./database/store";
import { EngineError } from "./engine/workflow";
import { WorkbookFormatError } from "./excel/parser";
import { logEvent } from "./logger";
import { rateLimit } from "./security/rate-limit";

export interface ApiError { error: { code: string; message: string; details?: unknown } }

export const ok = <T>(data: T, status = 200) => NextResponse.json(data, { status });
export const fail = (status: number, code: string, message: string, details?: unknown) =>
  NextResponse.json({ error: { code, message, ...(details !== undefined ? { details } : {}) } } satisfies ApiError, { status });

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}

type Ctx<P> = { params: Promise<P> };

/** Wraps a route handler: rate limiting + uniform error → JSON mapping. A thrown error never leaks internals. */
export function route<P = Record<string, never>>(
  handler: (req: Request, params: P) => Promise<Response>,
  opts: { limit?: number; windowMs?: number; name?: string } = {},
) {
  return async (req: Request, ctx?: Ctx<P>): Promise<Response> => {
    const name = opts.name ?? new URL(req.url).pathname;
    if (opts.limit !== 0) {
      const rl = rateLimit(`${clientIp(req)}:${name}`, opts.limit ?? 120, opts.windowMs ?? 60_000);
      if (!rl.ok) return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many requests. Please slow down." } }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
    }
    try {
      return await handler(req, ctx ? await ctx.params : ({} as P));
    } catch (e) {
      if (e instanceof EngineError) return fail(e.status, e.code, e.message);
      if (e instanceof ZodError) return fail(400, "INVALID_INPUT", "The request body is invalid.", e.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
      if (e instanceof WorkbookFormatError) return fail(e.code === "TOO_LARGE" ? 413 : e.code === "BAD_TYPE" ? 415 : 422, `FILE_${e.code}`, e.message);
      if (e instanceof DuplicateEventError) return fail(409, "DUPLICATE_EVENT", e.message);
      if (e instanceof VersionConflictError) return fail(409, "CONFLICT", "The event changed while processing. Please retry.");
      logEvent("error", "unhandled_api_error", { route: name, error: e instanceof Error ? e.message : String(e) });
      return fail(500, "INTERNAL_ERROR", "Something went wrong on our side. The failure was logged and no other events were affected.");
    }
  };
}

export async function readJson<T = unknown>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new EngineError("Request body must be valid JSON.", "INVALID_JSON", 400);
  }
}
