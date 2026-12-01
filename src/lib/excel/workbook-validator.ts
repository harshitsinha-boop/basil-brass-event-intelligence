import type { EventConfig } from "../types";

export type Cell = string | number | boolean | null | undefined;
export interface RawRow {
  row: number; // 1-based spreadsheet row number (header = 1)
  values: Record<string, Cell>; // keys normalised to snake_case
}
/** Format-neutral intermediate form. Every input adapter (xlsx, JSON, evaluator format) produces this. */
export interface RawRoster {
  guests: RawRow[] | null; // null => sheet missing
  event: RawRow[] | null;
  guestHeaders: string[];
  eventHeaders: string[];
}

export interface ValidationIssue {
  severity: "error" | "warning";
  sheet: "Guests" | "Event" | "Workbook";
  row?: number;
  column?: string;
  code: string;
  message: string;
  fix: string;
}

export interface RosterGuest {
  guestId: string;
  name: string;
  email: string;
  vip: boolean;
}
export interface ValidRoster {
  config: EventConfig;
  guests: RosterGuest[];
}
export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  roster: ValidRoster | null;
  summary: { guestCount: number; vipCount: number; eventId: string | null; eventName: string | null };
}

export const GUEST_COLUMNS = ["guest_id", "name", "email", "vip"] as const;
export const EVENT_COLUMNS = [
  "event_id",
  "event_name",
  "venue_capacity",
  "host_email",
  "reminder_gap_minutes",
  "rsvp_window_minutes",
] as const;

export const EMAIL_RE = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]{2,}$/;

const str = (c: Cell) => (c === null || c === undefined ? "" : String(c).trim());

function parsePositiveInt(c: Cell): number | null {
  if (c === null || c === undefined || c === "") return null;
  const n = typeof c === "number" ? c : Number(String(c).trim());
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) return null;
  return n;
}

function parseVip(c: Cell): boolean | "invalid" {
  const s = str(c).toLowerCase();
  if (s === "") return false;
  if (["yes", "y", "true", "1", "vip"].includes(s)) return true;
  if (["no", "n", "false", "0"].includes(s)) return false;
  return "invalid";
}

export function validateRoster(raw: RawRoster): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const err = (i: Omit<ValidationIssue, "severity">) => errors.push({ severity: "error", ...i });
  const warn = (i: Omit<ValidationIssue, "severity">) => warnings.push({ severity: "warning", ...i });

  // ── sheet presence ────────────────────────────────────────────────
  if (raw.guests === null)
    err({
      sheet: "Workbook",
      code: "MISSING_SHEET_GUESTS",
      message: 'The "Guests" sheet is missing.',
      fix: 'Add a sheet named "Guests" with columns: guest_id, name, email, vip.',
    });
  if (raw.event === null)
    err({
      sheet: "Workbook",
      code: "MISSING_SHEET_EVENT",
      message: 'The "Event" sheet is missing.',
      fix: 'Add a sheet named "Event" with one row: event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes.',
    });

  // ── column presence ───────────────────────────────────────────────
  if (raw.guests !== null)
    for (const col of GUEST_COLUMNS)
      if (!raw.guestHeaders.includes(col))
        err({
          sheet: "Guests",
          row: 1,
          column: col,
          code: "MISSING_COLUMN",
          message: `Guests sheet is missing the required column "${col}".`,
          fix: `Add a "${col}" column header in row 1 of the Guests sheet.`,
        });
  if (raw.event !== null)
    for (const col of EVENT_COLUMNS)
      if (!raw.eventHeaders.includes(col))
        err({
          sheet: "Event",
          row: 1,
          column: col,
          code: "MISSING_COLUMN",
          message: `Event sheet is missing the required column "${col}".`,
          fix: `Add a "${col}" column header in row 1 of the Event sheet.`,
        });

  const guestColsOk = raw.guests !== null && GUEST_COLUMNS.every((c) => raw.guestHeaders.includes(c));
  const eventColsOk = raw.event !== null && EVENT_COLUMNS.every((c) => raw.eventHeaders.includes(c));

  // ── guests ────────────────────────────────────────────────────────
  const guests: RosterGuest[] = [];
  if (raw.guests !== null) {
    if (raw.guests.length === 0)
      err({
        sheet: "Guests",
        code: "EMPTY_GUEST_LIST",
        message: "The guest list is empty.",
        fix: "Add at least one guest row under the header row.",
      });
    else if (guestColsOk) {
      const seenIds = new Map<string, number>();
      const seenEmails = new Map<string, number>();
      for (const r of raw.guests) {
        const guestId = str(r.values.guest_id);
        const name = str(r.values.name);
        const email = str(r.values.email);
        let rowOk = true;
        if (!guestId) {
          rowOk = false;
          err({ sheet: "Guests", row: r.row, column: "guest_id", code: "MISSING_GUEST_ID", message: `Row ${r.row}: guest_id is missing.`, fix: "Give every guest a unique guest_id such as G001." });
        } else if (seenIds.has(guestId.toLowerCase())) {
          rowOk = false;
          err({ sheet: "Guests", row: r.row, column: "guest_id", code: "DUPLICATE_GUEST_ID", message: `Row ${r.row}: guest_id "${guestId}" is already used in row ${seenIds.get(guestId.toLowerCase())}.`, fix: "Make each guest_id unique." });
        } else seenIds.set(guestId.toLowerCase(), r.row);

        if (!name)
          warn({ sheet: "Guests", row: r.row, column: "name", code: "MISSING_NAME", message: `Row ${r.row}: guest name is blank; the email address will be used instead.`, fix: "Add the guest's name for a more personal invitation." });

        if (!email) {
          rowOk = false;
          err({ sheet: "Guests", row: r.row, column: "email", code: "MISSING_EMAIL", message: `Row ${r.row}${guestId ? ` (${guestId})` : ""}: email is missing. Guests are reachable by email only.`, fix: "Enter the guest's email address." });
        } else if (!EMAIL_RE.test(email)) {
          rowOk = false;
          err({ sheet: "Guests", row: r.row, column: "email", code: "INVALID_EMAIL", message: `Row ${r.row}${guestId ? ` (${guestId})` : ""}: "${email}" is not a valid email address.`, fix: "Correct the email address (for example name@company.com)." });
        } else if (seenEmails.has(email.toLowerCase())) {
          warn({ sheet: "Guests", row: r.row, column: "email", code: "DUPLICATE_EMAIL", message: `Row ${r.row}: email "${email}" also appears in row ${seenEmails.get(email.toLowerCase())}. Replies from this address may be ambiguous.`, fix: "Use a distinct email per guest if possible." });
        } else seenEmails.set(email.toLowerCase(), r.row);

        const vip = parseVip(r.values.vip);
        if (vip === "invalid") {
          rowOk = false;
          err({ sheet: "Guests", row: r.row, column: "vip", code: "INVALID_VIP", message: `Row ${r.row}: vip value "${str(r.values.vip)}" is not recognised.`, fix: 'Use "Yes" or "No" in the vip column.' });
        } else if (str(r.values.vip) === "")
          warn({ sheet: "Guests", row: r.row, column: "vip", code: "BLANK_VIP", message: `Row ${r.row}: vip is blank and will be treated as "No".`, fix: 'Enter "Yes" or "No".' });

        if (rowOk && vip !== "invalid") guests.push({ guestId, name: name || email, email, vip });
      }
    }
  }

  // ── event ─────────────────────────────────────────────────────────
  let config: EventConfig | null = null;
  let eventId: string | null = null;
  let eventName: string | null = null;
  if (raw.event !== null) {
    if (raw.event.length === 0)
      err({ sheet: "Event", code: "EMPTY_EVENT", message: "The Event sheet has no data row.", fix: "Add one row below the header with the event details." });
    else if (eventColsOk) {
      if (raw.event.length > 1)
        warn({ sheet: "Event", row: raw.event[1].row, code: "MULTIPLE_EVENT_ROWS", message: "The Event sheet has more than one data row. Only the first row is used.", fix: "Keep exactly one event row per workbook." });
      const r = raw.event[0];
      const v = r.values;
      eventId = str(v.event_id) || null;
      eventName = str(v.event_name) || null;
      const hostEmail = str(v.host_email);
      const cap = parsePositiveInt(v.venue_capacity);
      const gap = parsePositiveInt(v.reminder_gap_minutes);
      const win = parsePositiveInt(v.rsvp_window_minutes);
      let ok = true;
      const e = (col: string, code: string, message: string, fix: string) => {
        ok = false;
        err({ sheet: "Event", row: r.row, column: col, code, message, fix });
      };
      if (!eventId) e("event_id", "MISSING_EVENT_ID", "event_id is missing.", "Provide an event ID such as EV-01.");
      else if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(eventId))
        e("event_id", "INVALID_EVENT_ID", `event_id "${eventId}" contains unsupported characters.`, "Use letters, digits, dashes or underscores only (max 40), e.g. EV-01.");
      if (!eventName) e("event_name", "MISSING_EVENT_NAME", "event_name is missing.", "Provide the event's name, e.g. Annual Client Dinner.");
      if (cap === null) e("venue_capacity", "INVALID_CAPACITY", `venue_capacity "${str(v.venue_capacity)}" must be a positive whole number.`, "Enter the number of seats the venue can hold, e.g. 60.");
      if (!hostEmail) e("host_email", "MISSING_HOST_EMAIL", "host_email is missing. The host cannot be told about the headcount or escalations.", "Enter the host's email address.");
      else if (!EMAIL_RE.test(hostEmail)) e("host_email", "INVALID_HOST_EMAIL", `host_email "${hostEmail}" is not a valid email address.`, "Correct the host email address.");
      if (gap === null) e("reminder_gap_minutes", "INVALID_REMINDER_GAP", `reminder_gap_minutes "${str(v.reminder_gap_minutes)}" must be a positive whole number of minutes.`, "Enter minutes to wait before each reminder, e.g. 15.");
      if (win === null) e("rsvp_window_minutes", "INVALID_RSVP_WINDOW", `rsvp_window_minutes "${str(v.rsvp_window_minutes)}" must be a positive whole number of minutes.`, "Enter minutes until the RSVP window closes, e.g. 45.");
      if (ok && gap !== null && win !== null && gap >= win)
        warn({ sheet: "Event", row: r.row, column: "reminder_gap_minutes", code: "GAP_NOT_BEFORE_CLOSE", message: "The reminder gap is not shorter than the RSVP window, so no reminders will be sent before the window closes.", fix: "Use a reminder gap shorter than the RSVP window." });
      if (ok && cap !== null && guests.length > cap)
        warn({ sheet: "Event", row: r.row, column: "venue_capacity", code: "CAPACITY_BELOW_GUESTS", message: `The guest list (${guests.length}) is larger than venue capacity (${cap}). Waitlisting may occur even before plus-ones.`, fix: "Check the venue capacity." });
      if (ok)
        config = { eventId: eventId!, eventName: eventName!, venueCapacity: cap!, hostEmail, reminderGapMinutes: gap!, rsvpWindowMinutes: win! };
    }
  }

  const ok = errors.length === 0 && config !== null && guests.length > 0;
  return {
    ok,
    errors,
    warnings,
    roster: ok && config ? { config, guests } : null,
    summary: { guestCount: guests.length, vipCount: guests.filter((g) => g.vip).length, eventId, eventName },
  };
}

/** Plain-English summary used in host notifications when a roster is rejected. */
export function describeIssues(issues: ValidationIssue[]): string {
  return issues.map((i, n) => `${n + 1}. [${i.sheet}${i.row ? ` row ${i.row}` : ""}] ${i.message} → ${i.fix}`).join("\n");
}
