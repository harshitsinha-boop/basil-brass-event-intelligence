import { EngineError } from "../engine/workflow";
import { MAX_UPLOAD_BYTES } from "../excel/parser";
import type { Mode } from "../types";

export interface RosterRequest {
  roster: { file?: { buffer: Buffer; name: string }; json?: unknown };
  mode: Mode;
  start: boolean;
}

/**
 * Input adapter for HTTP: accepts multipart (file + mode/start fields) or JSON ({event, guests, mode, start}).
 * If an evaluator contract needs another shape, add a branch here — the engine is untouched.
 */
export async function readRosterRequest(req: Request): Promise<RosterRequest> {
  const ct = req.headers.get("content-type") ?? "";
  const url = new URL(req.url);
  const modeOf = (v: unknown): Mode => (String(v ?? "").toUpperCase() === "LIVE" ? "LIVE" : "SIMULATION");
  const boolOf = (v: unknown) => ["true", "1", "yes"].includes(String(v ?? "").toLowerCase());
  if (ct.includes("multipart/form-data")) {
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > MAX_UPLOAD_BYTES + 64 * 1024) throw new EngineError("The file is larger than the 2 MB limit.", "FILE_TOO_LARGE", 413);
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new EngineError("The upload could not be read as multipart form data.", "BAD_UPLOAD", 400);
    }
    const f = form.get("file");
    if (!(f instanceof File)) throw new EngineError('Attach the workbook as a multipart field named "file".', "NO_FILE", 400);
    return {
      roster: { file: { buffer: Buffer.from(await f.arrayBuffer()), name: f.name || "upload.xlsx" } },
      mode: modeOf(form.get("mode") ?? url.searchParams.get("mode")),
      start: boolOf(form.get("start") ?? url.searchParams.get("start")),
    };
  }
  if (ct.includes("application/json")) {
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      throw new EngineError("Request body must be valid JSON.", "INVALID_JSON", 400);
    }
    return { roster: { json: body }, mode: modeOf(body.mode ?? url.searchParams.get("mode")), start: boolOf(body.start ?? url.searchParams.get("start")) };
  }
  throw new EngineError("Send multipart/form-data with a workbook, or application/json.", "UNSUPPORTED_MEDIA_TYPE", 415);
}
