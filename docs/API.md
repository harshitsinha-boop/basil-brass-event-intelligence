# API contract

All endpoints return JSON. Errors have the shape `{ "error": { "code": "…", "message": "…", "details"?: … } }`. No authentication is required (public demo / evaluator-friendly). Secrets are never returned.

## Workbook format
Sheet **Guests**: `guest_id, name, email, vip` · Sheet **Event** (one row): `event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes`. Sheet and header names are case-insensitive. Max 2 MB, `.xlsx`/`.xls`. The same fields are accepted as JSON: `{ "event": {…}, "guests": [{…}] }`.

## Endpoints
| Method & path | Description |
|---|---|
| `POST /api/events/validate` | Multipart (`file`) or JSON. Validation only — persists and sends nothing. `200 {valid:true, preview}` or `422 {valid:false, errors[], warnings[]}`. Each error: `{sheet,row,column,code,message,fix}` |
| `POST /api/events?mode=SIMULATION\|LIVE&start=true\|false` | Create (and optionally start). Multipart or JSON; `mode`/`start` may also be form fields / JSON keys. `201 {event}`; invalid roster `422 INVALID_ROSTER` (`emailsSent: 0`); duplicate `409 DUPLICATE_EVENT`; Live without keys `409 LIVE_NOT_CONFIGURED`; bad file `415/413` |
| `GET /api/events` | Event summaries |
| `GET /api/events/:eventId` | Full event: guests, messages, metrics, risk, allocation, dietary |
| `POST /api/events/:eventId/start` | Send invitations & schedule jobs. Idempotent |
| `GET /api/events/:eventId/guests[?status=ATTENDING]` | Guests |
| `POST /api/events/:eventId/replies` | `{guest_id? , from? , message, received_at?}` → interpretation + updated event. `404` unknown sender, `409` window closed, `400` empty |
| `POST /api/events/:eventId/simulate` | Simulation only. `{action:"scenario",guest_id,scenario_id}` · `{action:"autofill",seed?,count?,include_vips?}` · `{action:"non_response",guest_id}` · `{action:"trigger_reminders"}`. `GET` lists scenarios |
| `POST /api/events/:eventId/advance-time` | `{minutes}` (simulation clock) — fires due jobs in order |
| `POST /api/events/:eventId/close` | Close the window now. Idempotent |
| `GET /api/events/:eventId/report` | `{subject, body, lines[], totalHeadcount, dietary, escalations[]}`; `409` until closed |
| `GET /api/events/:eventId/capacity?capacity=&extra=2,3v` | What-if allocation (not persisted) |
| `GET /api/events/:eventId/activity` | Audit entries, outbound and inbound messages |
| `GET /api/activity`, `GET /api/portfolio`, `GET /api/config`, `GET /api/template` | Cross-event feed · dashboard aggregates · integration status · template download |
| `POST /api/classify` | Interpret a message without side effects |
| `POST /api/demo` `{stage:"full"\|"interactive"}` / `DELETE /api/demo` | Run / reset sample data (sample events only) |
| `GET\|POST /api/cron/tick` | Scheduler tick: reads the Gmail inbox, runs due reminders/closures (`Authorization: Bearer $CRON_SECRET`) |

## Example
```bash
curl -F file=@BasilBrass_Input_Template.xlsx "http://localhost:3000/api/events?mode=SIMULATION&start=true"
curl -X POST localhost:3000/api/events/EV-01/replies -H 'content-type: application/json' \
     -d '{"guest_id":"G001","message":"Absolutely! My wife will join me. I am vegetarian, but she has a nut allergy."}'
curl -X POST localhost:3000/api/events/EV-01/close
curl localhost:3000/api/events/EV-01/report
```

## Adapting to the evaluator's format
Add a branch in `src/lib/services/request.ts` (HTTP shape) and/or a function that returns a `RawRoster` (see `src/lib/excel/parser.ts`). The validator, engine and report are format-agnostic. Report status labels are centralised in `src/lib/engine/report.ts` (e.g. `OPT_OUT_REPORT_STATUS`).
