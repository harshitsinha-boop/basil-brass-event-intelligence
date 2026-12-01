import * as XLSX from "xlsx";
import type { Cell, RawRoster, RawRow } from "./workbook-validator";

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export class WorkbookFormatError extends Error {
  constructor(message: string, public code: "TOO_LARGE" | "BAD_TYPE" | "MALFORMED" | "EMPTY_FILE") {
    super(message);
  }
}

const HEADER_ALIASES: Record<string, string> = {
  guestid: "guest_id", id: "guest_id", guest: "guest_id",
  guest_name: "name", full_name: "name",
  email_address: "email", e_mail: "email", guest_email: "email",
  is_vip: "vip",
  eventid: "event_id", event_name: "event_name", eventname: "event_name", name_of_event: "event_name",
  capacity: "venue_capacity", venuecapacity: "venue_capacity",
  host: "host_email", hostemail: "host_email",
  reminder_gap: "reminder_gap_minutes", reminder_gap_mins: "reminder_gap_minutes",
  rsvp_window: "rsvp_window_minutes", rsvp_window_mins: "rsvp_window_minutes",
};

export function normaliseHeader(h: unknown): string {
  const k = String(h ?? "").trim().toLowerCase().replace(/[\s\-/]+/g, "_").replace(/[^a-z0-9_]/g, "");
  return HEADER_ALIASES[k] ?? k;
}

function findSheet(names: string[], candidates: string[]): string | null {
  const lc = names.map((n) => n.trim().toLowerCase());
  for (const c of candidates) {
    const i = lc.indexOf(c);
    if (i >= 0) return names[i];
  }
  return null;
}

function readSheet(ws: XLSX.WorkSheet): { rows: RawRow[]; headers: string[] } {
  const matrix = XLSX.utils.sheet_to_json<Cell[]>(ws, { header: 1, defval: null, raw: true, blankrows: false });
  if (matrix.length === 0) return { rows: [], headers: [] };
  const headers = (matrix[0] as Cell[]).map(normaliseHeader);
  const rows: RawRow[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const cells = matrix[i] as Cell[];
    if (cells.every((c) => c === null || c === undefined || String(c).trim() === "")) continue;
    const values: Record<string, Cell> = {};
    headers.forEach((h, idx) => {
      if (h) values[h] = cells[idx] ?? null;
    });
    rows.push({ row: i + 1, values });
  }
  return { rows, headers: headers.filter(Boolean) };
}

/** Parse an uploaded workbook into the format-neutral RawRoster. Never throws on content problems — only on unreadable files. */
export function parseWorkbookBuffer(buf: Buffer | Uint8Array, filename = "upload.xlsx"): RawRoster {
  if (buf.byteLength === 0) throw new WorkbookFormatError("The uploaded file is empty.", "EMPTY_FILE");
  if (buf.byteLength > MAX_UPLOAD_BYTES) throw new WorkbookFormatError("The file is larger than the 2 MB limit.", "TOO_LARGE");
  if (!/\.(xlsx|xls)$/i.test(filename)) throw new WorkbookFormatError("Only .xlsx or .xls workbooks are supported.", "BAD_TYPE");
  const b = Buffer.from(buf);
  const isZip = b[0] === 0x50 && b[1] === 0x4b; // xlsx
  const isOle = b[0] === 0xd0 && b[1] === 0xcf; // xls
  if (!isZip && !isOle) throw new WorkbookFormatError("This file is not a valid Excel workbook.", "BAD_TYPE");
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(b, { type: "buffer", cellDates: false, dense: false });
  } catch {
    throw new WorkbookFormatError("The workbook could not be read — it may be corrupted.", "MALFORMED");
  }
  const gName = findSheet(wb.SheetNames, ["guests", "guest"]);
  const eName = findSheet(wb.SheetNames, ["event", "events"]);
  const g = gName ? readSheet(wb.Sheets[gName]) : null;
  const e = eName ? readSheet(wb.Sheets[eName]) : null;
  return {
    guests: g ? g.rows : null,
    event: e ? e.rows : null,
    guestHeaders: g ? g.headers : [],
    eventHeaders: e ? e.headers : [],
  };
}

/** Input adapter #2: JSON payload (same logical fields). Lets an evaluator format be mapped without touching the engine. */
export function rawRosterFromJson(input: unknown): RawRoster {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const toRows = (v: unknown): RawRow[] | null => {
    if (!Array.isArray(v)) return null;
    return v.map((item, i) => {
      const values: Record<string, Cell> = {};
      for (const [k, val] of Object.entries((item ?? {}) as Record<string, unknown>))
        values[normaliseHeader(k)] = val as Cell;
      return { row: i + 2, values };
    });
  };
  const guests = toRows(o.guests ?? o.Guests);
  const evRaw = o.event ?? o.Event;
  const event = toRows(Array.isArray(evRaw) ? evRaw : evRaw ? [evRaw] : null);
  const headers = (rows: RawRow[] | null) => (rows ? Array.from(new Set(rows.flatMap((r) => Object.keys(r.values)))) : []);
  return { guests, event, guestHeaders: headers(guests), eventHeaders: headers(event) };
}

export function buildTemplateWorkbook(): Buffer {
  const wb = XLSX.utils.book_new();
  const guests = XLSX.utils.aoa_to_sheet([
    ["guest_id", "name", "email", "vip"],
    ["G001", "Neha Joshi", "neha.joshi@example.com", "Yes"],
  ]);
  const event = XLSX.utils.aoa_to_sheet([
    ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"],
    ["EV-01", "Annual Client Dinner", 60, "host@example.com", 15, 45],
  ]);
  XLSX.utils.book_append_sheet(wb, guests, "Guests");
  XLSX.utils.book_append_sheet(wb, event, "Event");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}

export function buildWorkbookFromRoster(
  guests: { guest_id: string; name: string; email: string; vip: string }[],
  event: Record<string, string | number>,
): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(guests, { header: ["guest_id", "name", "email", "vip"] }), "Guests");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([event]), "Event");
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
