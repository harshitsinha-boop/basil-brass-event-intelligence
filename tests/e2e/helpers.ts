import * as XLSX from "xlsx";

export function workbookBuffer(guests: unknown[][], event: unknown[]): Buffer {
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([["guest_id", "name", "email", "vip"], ...guests]), "Guests");
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"], event]), "Event");
  return Buffer.from(XLSX.write(b, { type: "buffer", bookType: "xlsx" }));
}
export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
