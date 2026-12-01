"use client";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Info, ShieldCheck, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { PageHeader } from "@/components/shell";
import { Badge, Button, Card, CardHeader, Segments, useToast, cn } from "@/components/ui";
import { VipBadge } from "@/components/event-widgets";
import { apiCall, useApi } from "@/lib/client/api";
import type { ValidationIssue } from "@/lib/excel/workbook-validator";

interface Preview {
  valid: boolean; errors: ValidationIssue[]; warnings: ValidationIssue[];
  summary: { guestCount: number; vipCount: number };
  preview: { event: { eventId: string; eventName: string; venueCapacity: number; hostEmail: string; reminderGapMinutes: number; rsvpWindowMinutes: number }; guests: { guestId: string; name: string; email: string; vip: boolean }[] } | null;
}
interface Cfg { liveReady: boolean; integrations: { key: string; configured: boolean; missing: string[]; required: string }[] }

const COLUMNS = {
  Guests: [["guest_id", "Unique ID per guest, e.g. G001"], ["name", "Full name"], ["email", "Valid email (guests are reached by email only)"], ["vip", "Yes / No — VIPs are seated first"]],
  Event: [["event_id", "e.g. EV-01 — prefixes every email subject"], ["event_name", "e.g. Annual Client Dinner"], ["venue_capacity", "Positive whole number of seats"], ["host_email", "Where the headcount and escalations go"], ["reminder_gap_minutes", "Minutes before each reminder (max two)"], ["rsvp_window_minutes", "Minutes after the first email until RSVPs close"]],
};

export default function NewEventPage() {
  const router = useRouter();
  const toast = useToast();
  const cfg = useApi<Cfg>("/api/config");
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"SIMULATION" | "LIVE">("SIMULATION");
  const [checking, setChecking] = useState(false);
  const [res, setRes] = useState<Preview | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [creating, setCreating] = useState<null | "start" | "draft">(null);
  const [drag, setDrag] = useState(false);

  const validate = useCallback(async (f: File) => {
    setFile(f); setRes(null); setFatal(null); setConfirm(false); setChecking(true);
    const fd = new FormData(); fd.set("file", f);
    const r = await apiCall<Preview>("/api/events/validate", { method: "POST", body: fd });
    setChecking(false);
    if (r.ok) setRes(r.data);
    else if (r.status === 422 && r.body?.errors) setRes(r.body as Preview);
    else setFatal(r.error.message);
  }, []);

  async function loadSample() {
    const blob = await fetch("/BasilBrass_Input_Template.xlsx").then((r) => r.blob());
    void validate(new File([blob], "BasilBrass_Input_Template.xlsx"));
  }

  async function create(start: boolean) {
    if (!file) return;
    setCreating(start ? "start" : "draft");
    const fd = new FormData(); fd.set("file", file); fd.set("mode", mode); fd.set("start", String(start));
    const r = await apiCall<{ event: { config: { eventId: string } } }>("/api/events", { method: "POST", body: fd });
    setCreating(null);
    if (!r.ok) return toast("error", r.error.message);
    toast("success", start ? (mode === "SIMULATION" ? "Event started. Invitations were sent to the simulated outbox." : "Event started. Invitations are going out.") : "Draft event saved. Nothing has been sent.");
    router.push(`/events/${encodeURIComponent(r.data.event.config.eventId)}`);
  }

  const valid = !!res?.valid;
  const liveOk = !!cfg.data?.liveReady;
  const p = res?.preview;
  const grouped = (res?.errors ?? []).reduce<Record<string, ValidationIssue[]>>((a, e) => ((a[e.sheet] ??= []).push(e), a), {});

  return (
    <>
      <PageHeader title="Create an event" description="Upload the roster, check it, then explicitly confirm. Nothing is sent to any guest until the workbook is valid and you say go." />
      <ol className="mb-6 flex flex-wrap gap-2 text-[12.5px] text-muted" aria-label="Steps">
        {["Upload", "Mode", "Preview & validate", "Confirm"].map((s, i) => <li key={s} className="flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1"><span className="grid size-4 place-items-center rounded-full bg-white/10 text-[10px] text-fg">{i + 1}</span>{s}</li>)}
      </ol>

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="min-w-0 space-y-5 lg:col-span-3">
          <Card>
            <CardHeader title="1 · Upload your workbook" subtitle="An .xlsx with a Guests sheet and an Event sheet (max 2 MB)."
              action={<a href="/api/template" className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-xl border border-line bg-elevated px-3 text-sm hover:bg-[#262626]"><Download className="size-3.5" /> Template</a>} />
            <div className="p-5 pt-4">
              <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) void validate(f); }}
                className={cn("flex flex-col items-center rounded-2xl border border-dashed px-6 py-10 text-center transition-colors", drag ? "border-accent bg-accent/5" : "border-white/15 bg-surface-2")}>
                <div className="mb-3 grid size-11 place-items-center rounded-xl bg-white/5 text-accent-2">{file ? <FileSpreadsheet className="size-5" /> : <Upload className="size-5" />}</div>
                <p className="text-sm font-medium">{file ? file.name : "Drag your Excel file here"}</p>
                <p className="mt-1 text-[13px] text-muted">{file ? `${(file.size / 1024).toFixed(1)} KB` : "or choose a file from your computer"}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button onClick={() => input.current?.click()}>{file ? "Choose another file" : "Choose file"}</Button>
                  <Button variant="ghost" onClick={loadSample}>Use the supplied sample roster</Button>
                </div>
                <input ref={input} type="file" accept=".xlsx,.xls" className="sr-only" aria-label="Upload workbook" data-testid="file-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) void validate(f); e.target.value = ""; }} />
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="2 · Choose a mode" subtitle="Simulation needs no keys and sends nothing real." />
            <div className="grid gap-3 p-5 pt-4 sm:grid-cols-2">
              {([["SIMULATION", "Simulation", "Virtual inbox, artificial replies, accelerated clock. Perfect for demos and testing."], ["LIVE", "Live", "Real emails from your Gmail account, replies read from its inbox, AI interpretation by Gemini."]] as const).map(([id, label, body]) => {
                const disabled = id === "LIVE" && !liveOk;
                return (
                  <button key={id} type="button" disabled={disabled} onClick={() => setMode(id)} aria-pressed={mode === id}
                    className={cn("focus-ring rounded-2xl border p-4 text-left transition-colors", mode === id ? "border-accent/60 bg-accent/8" : "border-line bg-surface-2 hover:bg-elevated", disabled && "cursor-not-allowed opacity-50")}>
                    <div className="flex items-center justify-between"><span className="font-medium">{label}</span>{mode === id && <CheckCircle2 className="size-4 text-accent" />}</div>
                    <p className="mt-1 text-[13px] leading-snug text-muted">{body}</p>
                    {disabled && <p className="mt-2 text-[12px] text-warning">Add Gemini, Gmail and Supabase keys in Settings to enable.</p>}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card>
            <CardHeader title="3 · Preview & validate" subtitle="We check every row before anything can be sent." />
            <div className="space-y-4 p-5 pt-4" aria-live="polite">
              {checking && <p className="text-sm text-muted">Reading workbook…</p>}
              {!file && !checking && <p className="text-sm text-muted">Upload a file to see the event details and guest list here.</p>}
              {fatal && <div role="alert" className="flex gap-3 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger"><AlertCircle className="mt-0.5 size-4 shrink-0" />{fatal}</div>}
              {res && !res.valid && (
                <div data-testid="validation-errors" role="alert" className="rounded-xl border border-danger/30 bg-danger/8 p-4">
                  <div className="flex items-center gap-2 font-medium text-danger"><AlertCircle className="size-4" />{res.errors.length} problem{res.errors.length === 1 ? "" : "s"} found — nothing will be sent</div>
                  <div className="mt-3 space-y-4">
                    {Object.entries(grouped).map(([sheet, items]) => (
                      <div key={sheet}>
                        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{sheet === "Workbook" ? "Workbook" : `${sheet} sheet`}</div>
                        <ul className="space-y-2">{items.map((e, i) => (
                          <li key={i} className="rounded-lg bg-black/20 p-3 text-[13.5px]"><div className="flex flex-wrap items-center gap-2"><span>{e.message}</span>{e.row && <Badge tone="danger">row {e.row}</Badge>}</div><div className="mt-1 text-[12.5px] text-muted">How to fix: {e.fix}</div></li>
                        ))}</ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {res?.valid && p && (
                <div data-testid="validation-ok" className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-medium text-success"><ShieldCheck className="size-4" /> Workbook is valid · {res.summary.guestCount} guest{res.summary.guestCount === 1 ? "" : "s"}, {res.summary.vipCount} VIP</div>
                  <dl className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface-2 p-4 text-sm sm:grid-cols-3">
                    {[["Event", p.event.eventName], ["Event ID", p.event.eventId], ["Venue capacity", `${p.event.venueCapacity} seats`], ["Host", p.event.hostEmail], ["Reminder gap", `${p.event.reminderGapMinutes} min`], ["RSVP window", `${p.event.rsvpWindowMinutes} min`]].map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[11px] uppercase tracking-wider text-muted">{k}</dt><dd className="mt-0.5 truncate font-medium">{v}</dd></div>)}
                  </dl>
                  <div className="overflow-hidden rounded-xl border border-line">
                    <table className="w-full text-sm"><thead className="bg-surface-2 text-left text-[11px] uppercase tracking-wider text-muted"><tr><th className="px-3 py-2">ID</th><th className="px-3 py-2">Name</th><th className="hidden px-3 py-2 sm:table-cell">Email</th><th className="px-3 py-2"></th></tr></thead>
                      <tbody>{p.guests.slice(0, 8).map((g) => <tr key={g.guestId} className="border-t border-line"><td className="px-3 py-2 font-mono text-xs text-muted">{g.guestId}</td><td className="px-3 py-2">{g.name}</td><td className="hidden px-3 py-2 text-muted sm:table-cell">{g.email}</td><td className="px-3 py-2 text-right">{g.vip && <VipBadge />}</td></tr>)}</tbody></table>
                    {p.guests.length > 8 && <div className="border-t border-line bg-surface-2 px-3 py-2 text-xs text-muted">+ {p.guests.length - 8} more guests</div>}
                  </div>
                </div>
              )}
              {res && res.warnings.length > 0 && (
                <ul className="space-y-2">{res.warnings.map((w, i) => <li key={i} className="flex gap-2 rounded-lg border border-warning/25 bg-warning/8 p-3 text-[13px] text-warning"><Info className="mt-0.5 size-4 shrink-0" /><span>{w.message}</span></li>)}</ul>
              )}
            </div>
          </Card>
        </div>

        <div className="min-w-0 space-y-5 lg:col-span-2">
          <Card className="lg:sticky lg:top-6">
            <CardHeader title="4 · Confirm & start" subtitle="This is the point of no return for invitations." />
            <div className="space-y-4 p-5 pt-4">
              <ul className="space-y-2 text-[13.5px] text-muted">
                <li className="flex gap-2"><CheckCircle2 className={cn("mt-0.5 size-4 shrink-0", valid ? "text-success" : "text-white/20")} />Workbook validated</li>
                <li className="flex gap-2"><CheckCircle2 className={cn("mt-0.5 size-4 shrink-0", "text-success")} />Mode: <strong className="text-fg">{mode === "LIVE" ? "Live" : "Simulation"}</strong></li>
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />Emails go to guests and the host only — never the caterer</li>
              </ul>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface-2 p-3 text-[13.5px]">
                <input type="checkbox" className="mt-0.5 size-4 accent-[#648CFF]" checked={confirm} disabled={!valid} onChange={(e) => setConfirm(e.target.checked)} data-testid="confirm-checkbox" />
                <span>{valid && p ? <>I confirm sending {mode === "LIVE" ? "" : "(simulated) "}invitations to <strong>{res!.summary.guestCount}</strong> guest{res!.summary.guestCount === 1 ? "" : "s"} for <strong>{p.event.eventName}</strong>.</> : "Validate a workbook to enable confirmation."}</span>
              </label>
              <Button variant="primary" size="lg" className="w-full" disabled={!valid || !confirm} loading={creating === "start"} onClick={() => create(true)} data-testid="create-start">Create event &amp; send invitations</Button>
              <Button className="w-full" disabled={!valid} loading={creating === "draft"} onClick={() => create(false)}>Save as draft (send nothing yet)</Button>
            </div>
          </Card>

          <Card>
            <CardHeader title="Supported columns" subtitle="Header names are matched case-insensitively." />
            <div className="space-y-4 p-5 pt-3 text-[13px]">
              {Object.entries(COLUMNS).map(([sheet, cols]) => (
                <div key={sheet}><div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Sheet “{sheet}”</div>
                  <ul className="space-y-1.5">{cols.map(([c, d]) => <li key={c} className="flex gap-2"><code className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 font-mono text-[11.5px] text-accent-2">{c}</code><span className="text-muted">{d}</span></li>)}</ul></div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
