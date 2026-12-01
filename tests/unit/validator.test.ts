import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { buildTemplateWorkbook, parseWorkbookBuffer, rawRosterFromJson, WorkbookFormatError } from "@/lib/excel/parser";
import { validateRoster } from "@/lib/excel/workbook-validator";

const fixture = fs.readFileSync(path.join(__dirname, "../fixtures/BasilBrass_Input_Template.xlsx"));

function wb(sheets: Record<string, unknown[][]>): Buffer {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return Buffer.from(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
}
const GH = ["guest_id", "name", "email", "vip"];
const EH = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
const goodEvent = ["EV-01", "Dinner", 60, "host@example.com", 15, 45];
const check = (buf: Buffer) => validateRoster(parseWorkbookBuffer(buf, "x.xlsx"));
const codes = (r: ReturnType<typeof check>) => r.errors.map((e) => e.code);

describe("workbook validation", () => {
  it("accepts the supplied template exactly as given", () => {
    const r = check(fixture);
    expect(r.ok).toBe(true);
    expect(r.roster!.config).toEqual({ eventId: "EV-01", eventName: "Annual Client Dinner", venueCapacity: 60, hostEmail: "host@example.com", reminderGapMinutes: 15, rsvpWindowMinutes: 45 });
    expect(r.roster!.guests).toEqual([{ guestId: "G001", name: "Neha Joshi", email: "neha.joshi@example.com", vip: true }]);
  });
  it("accepts the generated template download", () => expect(check(buildTemplateWorkbook()).ok).toBe(true));
  it("1. rejects a missing Guests sheet", () => expect(codes(check(wb({ Event: [EH, goodEvent] })))).toContain("MISSING_SHEET_GUESTS"));
  it("2. rejects a missing Event sheet", () => expect(codes(check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "No"]] })))).toContain("MISSING_SHEET_EVENT"));
  it("3. rejects an empty guest list", () => expect(codes(check(wb({ Guests: [GH], Event: [EH, goodEvent] })))).toContain("EMPTY_GUEST_LIST"));
  it("4. rejects a guest with no email and points at the row", () => {
    const r = check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "No"], ["G2", "B", "", "No"]], Event: [EH, goodEvent] }));
    const e = r.errors.find((x) => x.code === "MISSING_EMAIL")!;
    expect(e.sheet).toBe("Guests");
    expect(e.row).toBe(3);
    expect(e.fix).toBeTruthy();
  });
  it("5. rejects an invalid email", () => expect(codes(check(wb({ Guests: [GH, ["G1", "A", "not-an-email", "No"]], Event: [EH, goodEvent] })))).toContain("INVALID_EMAIL"));
  it("6. rejects a missing host email", () => expect(codes(check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "No"]], Event: [EH, ["EV-01", "D", 60, "", 15, 45]] })))).toContain("MISSING_HOST_EMAIL"));
  it("7. rejects duplicate guest IDs", () => expect(codes(check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "No"], ["G1", "B", "b@x.com", "No"]], Event: [EH, goodEvent] })))).toContain("DUPLICATE_GUEST_ID"));
  it.each([["0"], [-5], [2.5], ["abc"], [""]])("8. rejects invalid venue capacity %s", (cap) =>
    expect(codes(check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "No"]], Event: [EH, ["EV-01", "D", cap, "h@x.com", 15, 45]] })))).toContain("INVALID_CAPACITY"));
  it("9. rejects an invalid reminder gap", () => expect(codes(check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "No"]], Event: [EH, ["EV-01", "D", 60, "h@x.com", 0, 45]] })))).toContain("INVALID_REMINDER_GAP"));
  it("10. rejects an invalid RSVP window", () => expect(codes(check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "No"]], Event: [EH, ["EV-01", "D", 60, "h@x.com", 15, "soon"]] })))).toContain("INVALID_RSVP_WINDOW"));
  it("rejects missing event id and name", () => {
    const c = codes(check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "No"]], Event: [EH, ["", "", 60, "h@x.com", 15, 45]] })));
    expect(c).toContain("MISSING_EVENT_ID");
    expect(c).toContain("MISSING_EVENT_NAME");
  });
  it("rejects missing columns", () => expect(codes(check(wb({ Guests: [["guest_id", "name"], ["G1", "A"]], Event: [EH, goodEvent] })))).toContain("MISSING_COLUMN"));
  it("warns (not errors) about a duplicate email and gap >= window", () => {
    const r = check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "No"], ["G2", "B", "a@x.com", "No"]], Event: [EH, ["EV-01", "D", 60, "h@x.com", 50, 45]] }));
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(["DUPLICATE_EMAIL", "GAP_NOT_BEFORE_CLOSE"]));
  });
  it("accepts numeric strings and Y/N vip flags", () => {
    const r = check(wb({ Guests: [GH, ["G1", "A", "a@x.com", "Y"], ["G2", "B", "b@x.com", "n"]], Event: [EH, ["EV-01", "D", "60", "h@x.com", "15", "45"]] }));
    expect(r.ok).toBe(true);
    expect(r.roster!.guests.map((g) => g.vip)).toEqual([true, false]);
  });
  it("11. rejects a malformed workbook / wrong file type safely", () => {
    expect(() => parseWorkbookBuffer(Buffer.from("this is not excel"), "x.xlsx")).toThrow(WorkbookFormatError);
    expect(() => parseWorkbookBuffer(Buffer.from([0x50, 0x4b, 1, 2, 3, 4]), "x.xlsx")).toThrow(WorkbookFormatError);
    expect(() => parseWorkbookBuffer(Buffer.alloc(0), "x.xlsx")).toThrow(WorkbookFormatError);
    expect(() => parseWorkbookBuffer(fixture, "x.pdf")).toThrow(WorkbookFormatError);
    expect(() => parseWorkbookBuffer(Buffer.alloc(3 * 1024 * 1024, 1), "x.xlsx")).toThrow(/2 MB/);
  });
  it("JSON input adapter produces the same validation result", () => {
    const r = validateRoster(rawRosterFromJson({ guests: [{ guest_id: "G1", name: "A", email: "a@x.com", vip: "Yes" }], event: { event_id: "EV-9", event_name: "X", venue_capacity: 10, host_email: "h@x.com", reminder_gap_minutes: 5, rsvp_window_minutes: 20 } }));
    expect(r.ok).toBe(true);
    expect(r.roster!.config.eventId).toBe("EV-9");
  });
});
