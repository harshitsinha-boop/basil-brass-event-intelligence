"use client";
import { ArrowLeft, Check, Clock, Copy, FastForward, FileText, Inbox, Lock, Mail, Play, Send, Sparkles, UserX, Wand2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { DotLegend, EventStatusBadge, GuestStatusBadge, ModeBadge, RiskBadge, SampleBadge, STATUS_META, VipBadge } from "@/components/event-widgets";
import { PageHeader } from "@/components/shell";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorNote, Segments, Sheet, Skeleton, Stat, Tabs, Tip, useToast, cn } from "@/components/ui";
import { fmtTime, minutesBetween, post, useApi } from "@/lib/client/api";
import { SCENARIOS } from "@/lib/simulation/scenarios";
import type { EventDto } from "@/lib/services/event-service";
import type { Guest, GuestStatus } from "@/lib/types";

type Filter = "all" | "attending" | "pending" | "vip" | "clarification" | "waitlisted" | "declined";
const FILTERS: { id: Filter; label: string; fn: (g: Guest) => boolean }[] = [
  { id: "all", label: "All guests", fn: () => true },
  { id: "attending", label: "Attending", fn: (g) => g.status === "ATTENDING" },
  { id: "pending", label: "Pending", fn: (g) => g.status === "AWAITING_RESPONSE" || g.status === "INVITED" },
  { id: "vip", label: "VIP", fn: (g) => g.vip },
  { id: "clarification", label: "Clarification", fn: (g) => g.status === "CLARIFICATION_REQUIRED" },
  { id: "waitlisted", label: "Waitlisted", fn: (g) => g.status === "WAITLISTED" },
  { id: "declined", label: "Declined", fn: (g) => g.status === "DECLINED" || g.status === "DO_NOT_CONTACT" },
];

export default function EventOperations() {
  const { eventId } = useParams<{ eventId: string }>();
  const id = decodeURIComponent(eventId);
  const { data, error, loading, reload, setData } = useApi<{ event: EventDto }>(`/api/events/${encodeURIComponent(id)}`, { refreshMs: 3000 });
  const toast = useToast();
  const [tab, setTab] = useState<"guests" | "simulate" | "comms" | "report">("guests");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const ev = data?.event;

  async function act(key: string, path: string, body?: unknown, okMsg?: string) {
    setBusy(key);
    const r = await post<{ event: EventDto }>(`/api/events/${encodeURIComponent(id)}${path}`, body);
    setBusy(null);
    if (!r.ok) { toast("error", r.error.message); return null; }
    if (r.data.event) setData({ event: r.data.event });
    if (okMsg) toast("success", okMsg);
    return r.data;
  }

  const filtered = useMemo(() => (ev ? ev.guests.filter(FILTERS.find((f) => f.id === filter)!.fn) : []), [ev, filter]);
  if (error && !ev) return <><BackLink /><ErrorNote message={error.message} onRetry={reload} /></>;
  if (loading || !ev) return <><BackLink /><Skeleton className="mb-4 h-10 w-80" /><div className="grid grid-cols-2 gap-3 md:grid-cols-4"><Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div></>;

  const m = ev.metrics;
  const isSim = ev.mode === "SIMULATION";
  const minsLeft = ev.closesAt && ev.status === "RUNNING" ? minutesBetween(ev.now, ev.closesAt) : null;
  const guest = open ? ev.guests.find((g) => g.guestId === open) ?? null : null;
  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, ev.guests.filter(f.fn).length])) as Record<Filter, number>;

  return (
    <>
      <BackLink />
      <PageHeader
        eyebrow={<div className="flex flex-wrap items-center gap-1.5"><span className="font-mono text-[12px] tracking-wider text-muted">{ev.config.eventId}</span><EventStatusBadge status={ev.status} /><ModeBadge mode={ev.mode} />{ev.isSample && <SampleBadge />}<RiskBadge category={ev.risk.category} /></div>}
        title={ev.config.eventName}
        description={ev.status === "DRAFT" ? "Draft — nothing has been sent. Start the event to send every guest their invitation."
          : ev.status === "RUNNING" ? `${isSim ? "Simulated time" : "Now"} ${fmtTime(ev.now)} IST · RSVP window closes ${fmtTime(ev.closesAt)}${minsLeft !== null ? ` (${Math.max(0, minsLeft)} min left)` : ""}. ${ev.risk.reason}`
          : `Closed ${fmtTime(ev.closedAt, true)}. Final headcount ${ev.report?.totalHeadcount ?? 0} of ${ev.config.venueCapacity} seats.`}
        actions={<>
          {ev.status === "DRAFT" && <Button variant="primary" loading={busy === "start"} onClick={() => act("start", "/start", {}, isSim ? "Event started — invitations are in the simulated outbox." : "Event started.")} data-testid="start-event"><Play className="size-4" /> Start &amp; send invitations</Button>}
          {ev.status === "RUNNING" && <Button variant="primary" loading={busy === "close"} onClick={() => act("close", "/close", {}, "RSVP window closed and the final report was sent to the host.").then((d) => d && setTab("report"))} data-testid="close-event"><Lock className="size-4" /> Close RSVP window</Button>}
          {ev.status === "CLOSED" && <Button variant="primary" onClick={() => setTab("report")}><FileText className="size-4" /> View final report</Button>}
        </>}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        {[
          { l: "Venue capacity", v: m.capacity, h: "seats" },
          { l: "Invited", v: m.total, h: `${m.invitationsSent} emailed` },
          { l: "Confirmed guests", v: m.attendingGuests, h: "said yes", t: "success" as const },
          { l: "Confirmed seats", v: m.confirmedSeats, h: "incl. plus-ones", t: "accent" as const, tip: m.projected ? "Projected from current replies. Final allocation happens when the window closes." : "Final allocated seats." },
          { l: "Pending", v: m.pending, h: "no reply yet", t: m.pending ? ("warning" as const) : undefined },
          { l: "Clarification", v: m.clarification, h: "awaiting answer", t: m.clarification ? ("warning" as const) : undefined },
          { l: "Waitlisted", v: m.waitlistedParties, h: `${m.waitlistedSeats} seats`, tip: m.projected ? "Parties that would not fit if the window closed now." : undefined },
          { l: "VIPs to watch", v: m.vipAttention, h: `of ${m.vipTotal} VIPs`, t: m.vipAttention ? ("danger" as const) : undefined, tip: "VIPs who have not given a clear answer. Silent VIPs are escalated to the host at closure." },
        ].map((s) => <Card key={s.l} className="p-4"><Stat label={s.l} value={s.v} hint={s.h} tone={s.t} tip={s.tip} /></Card>)}
      </div>

      <Card className="mt-4 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-[15px] font-semibold">RSVP progress</h2>
          <span className="text-[13px] text-muted tabular">{m.total - m.pending} of {m.total} guests have answered · seats {m.confirmedSeats}/{m.capacity}</span></div>
        <Segments height={12} parts={(Object.keys(STATUS_META) as GuestStatus[]).map((s) => ({ value: m.byStatus[s] ?? 0, color: STATUS_META[s].color, label: STATUS_META[s].label }))} />
        <div className="mt-3"><DotLegend items={(Object.keys(STATUS_META) as GuestStatus[]).filter((s) => m.byStatus[s]).map((s) => ({ label: STATUS_META[s].label, color: STATUS_META[s].color, value: m.byStatus[s] }))} /></div>
      </Card>

      <div className="mt-6"><Tabs value={tab} onChange={setTab} items={[{ id: "guests", label: "Guests", count: ev.guests.length }, ...(isSim ? [{ id: "simulate" as const, label: "Simulated inbox" }] : []), { id: "comms", label: "Communications", count: ev.outbound.length }, { id: "report", label: "Final report" }]} /></div>

      {tab === "guests" && (
        <Card className="mt-4">
          <div className="flex flex-wrap gap-1.5 p-4 pb-3" role="group" aria-label="Filter guests">
            {FILTERS.map((f) => (
              <button key={f.id} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id}
                className={cn("focus-ring rounded-full border px-3 py-1 text-[12.5px] transition-colors", filter === f.id ? "border-accent/50 bg-accent/12 text-accent-2" : "border-line text-muted hover:text-fg")}>
                {f.label} <span className="tabular opacity-70">{counts[f.id]}</span>
              </button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm" data-testid="guest-table">
              <thead className="border-y border-line bg-surface-2 text-left text-[11px] uppercase tracking-wider text-muted">
                <tr><th className="px-4 py-2.5">Guest</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5 text-center">Plus-ones</th><th className="px-3 py-2.5">Dietary</th><th className="px-3 py-2.5">Last response</th><th className="px-3 py-2.5">Communication</th></tr>
              </thead>
              <tbody>
                {filtered.map((g) => {
                  const out = ev.outbound.filter((o) => o.guestId === g.guestId);
                  const hasAllergy = g.dietary.some((d) => d.category === "Allergies");
                  return (
                    <tr key={g.guestId} tabIndex={0} onClick={() => setOpen(g.guestId)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpen(g.guestId)}
                      className="focus-ring cursor-pointer border-b border-line transition-colors last:border-0 hover:bg-white/[0.03]" data-testid={`guest-row-${g.guestId}`}>
                      <td className="px-4 py-3"><div className="flex items-center gap-2"><span className="font-medium">{g.name}</span>{g.vip && <VipBadge />}</div><div className="font-mono text-[11px] text-muted">{g.guestId}</div></td>
                      <td className="px-3 py-3"><GuestStatusBadge status={g.status} /></td>
                      <td className="px-3 py-3 text-center tabular">{g.status === "ATTENDING" || g.status === "WAITLISTED" ? g.plusOnes : "—"}</td>
                      <td className="px-3 py-3">{g.dietary.length ? <Badge tone={hasAllergy ? "danger" : "accent"}>{hasAllergy ? "Allergy · " : ""}{g.dietary.length}</Badge> : <span className="text-muted">—</span>}</td>
                      <td className="px-3 py-3 text-muted tabular">{fmtTime(g.lastReplyAt)}</td>
                      <td className="px-3 py-3 text-[12.5px] text-muted">{commStatus(g, out.length, out.some((o) => o.status === "failed" || o.status === "bounced"))}</td>
                    </tr>
                  );
                })}
                {!filtered.length && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted">No guests match this filter.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "simulate" && isSim && <SimulatePanel ev={ev} busy={busy} act={act} onEvent={(e) => setData({ event: e })} />}

      {tab === "comms" && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card><CardHeader title={isSim ? "Simulated outbox" : "Sent emails"} subtitle="Everything the platform sent. Recipients are guests and the host only." />
            <ul className="divide-y divide-line p-2">
              {[...ev.outbound].reverse().map((o) => (
                <li key={o.id}><details className="group rounded-xl px-3 py-2.5 open:bg-surface-2">
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-3"><div className="min-w-0"><div className="truncate text-[13.5px] font-medium">{o.subject}</div><div className="truncate text-[12px] text-muted">to {o.to} · {fmtTime(o.createdAt, true)}</div></div><Badge tone={o.status === "failed" || o.status === "bounced" ? "danger" : o.status === "delivered" ? "success" : "neutral"}>{o.status}</Badge></summary>
                  <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-black/30 p-3 font-mono text-[12px] leading-relaxed text-muted">{o.text}</pre>
                  {o.error && <p className="mt-2 text-xs text-danger">{o.error}</p>}
                </details></li>
              ))}
              {!ev.outbound.length && <li className="p-6 text-center text-sm text-muted">No emails yet. Start the event to send invitations.</li>}
            </ul></Card>
          <Card><CardHeader title="Guest replies" subtitle="Original messages are preserved exactly as received." />
            <ul className="space-y-2 p-4">
              {[...ev.inbound].reverse().map((r) => (
                <li key={r.id} className="rounded-xl border border-line bg-surface-2 p-3 text-[13.5px]"><div className="mb-1 flex items-center justify-between text-[12px] text-muted"><span>{ev.guests.find((g) => g.guestId === r.guestId)?.name ?? r.from}</span><span>{fmtTime(r.receivedAt, true)}</span></div><p>“{r.body}”</p><div className="mt-2 flex flex-wrap gap-1.5"><Badge tone={r.processing === "processed" ? "success" : r.processing.startsWith("ignored") ? "neutral" : "warning"}>{r.processing.replace(/_/g, " ")}</Badge>{r.classification && <Badge tone="accent">{r.classification.attendance} · {Math.round(r.classification.confidence * 100)}%</Badge>}</div></li>
              ))}
              {!ev.inbound.length && <li className="p-4 text-center text-sm text-muted">No replies yet.</li>}
            </ul></Card>
        </div>
      )}

      {tab === "report" && <ReportTab ev={ev} onClose={() => act("close", "/close", {}, "RSVP window closed and the final report was sent to the host.")} busy={busy === "close"} />}

      <Sheet open={!!guest} onClose={() => setOpen(null)} title={guest?.name} subtitle={guest && <span className="flex items-center gap-2"><span className="font-mono text-xs">{guest.guestId}</span><span>{guest.email}</span></span>}>
        {guest && <GuestPanel ev={ev} g={guest} />}
      </Sheet>
    </>
  );
}

function BackLink() {
  return <Link href="/events" className="focus-ring mb-4 inline-flex items-center gap-1.5 rounded-lg text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" /> All events</Link>;
}

function commStatus(g: Guest, sent: number, failed: boolean) {
  if (failed) return <span className="text-danger">Delivery problem</span>;
  if (g.status === "DO_NOT_CONTACT") return "Opted out · no further email";
  if (g.status === "DECLINED") return `${sent} sent · none further`;
  if (!sent) return "Not emailed yet";
  const bits = [`${sent} email${sent === 1 ? "" : "s"}`];
  if (g.reminderCount) bits.push(`${g.reminderCount} reminder${g.reminderCount === 1 ? "" : "s"}`);
  if (g.clarificationCount) bits.push("clarified");
  return bits.join(" · ");
}

// ───────────────────────── side panel ─────────────────────────
function GuestPanel({ ev, g }: { ev: EventDto; g: Guest }) {
  const timeline = [
    ...ev.outbound.filter((o) => o.guestId === g.guestId).map((o) => ({ at: o.createdAt, kind: "out" as const, title: o.subject, body: o.status === "failed" ? `Failed: ${o.error}` : `Email ${o.status}`, key: o.id })),
    ...ev.inbound.filter((i) => i.guestId === g.guestId).map((i) => ({ at: i.receivedAt, kind: "in" as const, title: `“${i.body}”`, body: i.classification ? `${i.classification.reason} (${Math.round(i.classification.confidence * 100)}% confidence)` : (i.note ?? i.processing), key: i.id })),
    ...ev.audit.filter((a) => a.guestId === g.guestId && !["reply_interpreted", "email_failed"].includes(a.type)).map((a) => ({ at: a.at, kind: "sys" as const, title: a.message, body: "", key: a.id })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2"><GuestStatusBadge status={g.status} />{g.vip && <VipBadge />}{g.plusOnes > 0 && <Badge tone="accent">+{g.plusOnes} plus-one{g.plusOnes > 1 ? "s" : ""}</Badge>}</div>
      {g.resolutionReason && <p className="rounded-xl border border-line bg-surface-2 p-3 text-[13px] text-muted">Resolution: <span className="text-fg">{g.resolutionReason.replace(/_/g, " ")}</span></p>}
      {g.waitlistReason && <p className="rounded-xl border border-accent/25 bg-accent/8 p-3 text-[13px] text-accent-2">{g.waitlistReason}</p>}
      <div><h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Dietary requirements</h4>
        {g.dietary.length ? <ul className="space-y-1.5">{g.dietary.map((d, i) => <li key={i} className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-[13.5px]"><span>{d.requirement} <span className="text-muted">· {d.person === "guest" ? "guest" : "plus-one"}</span></span><Badge tone={d.type === "allergy" ? "danger" : "accent"}>{d.type === "allergy" ? "Allergy" : d.type}</Badge></li>)}</ul> : <p className="text-sm text-muted">None reported.</p>}</div>
      <div><h4 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted">Response history & communications</h4>
        {timeline.length ? <ol className="relative space-y-4 border-l border-line pl-5">{timeline.map((t) => (
          <li key={t.key} className="relative"><span className={cn("absolute -left-[26px] top-1 size-2.5 rounded-full ring-4 ring-surface", t.kind === "in" ? "bg-success" : t.kind === "out" ? "bg-accent" : "bg-muted")} />
            <div className="text-[11.5px] text-muted">{fmtTime(t.at, true)} · {t.kind === "in" ? "Guest replied" : t.kind === "out" ? "We emailed" : "System"}</div>
            <div className="mt-0.5 text-[13.5px]">{t.title}</div>{t.body && <div className="text-[12.5px] text-muted">{t.body}</div>}</li>))}</ol> : <p className="text-sm text-muted">Nothing yet.</p>}</div>
    </div>
  );
}

// ───────────────────────── simulation ─────────────────────────
function SimulatePanel({ ev, busy, act, onEvent }: { ev: EventDto; busy: string | null; act: (k: string, p: string, b?: unknown, m?: string) => Promise<unknown>; onEvent: (e: EventDto) => void }) {
  const toast = useToast();
  const open = ev.status === "RUNNING";
  const eligible = ev.guests.filter((g) => g.status !== "DO_NOT_CONTACT");
  const [guestId, setGuestId] = useState("");
  const [scenario, setScenario] = useState("yes_simple");
  const [custom, setCustom] = useState("");
  const [last, setLast] = useState<null | { msg: string; cls: EventDto["inbound"][number]["classification"]; source: string | null; code: string }>(null);
  const gid = guestId || eligible[0]?.guestId || "";
  const nextReminder = ev.jobs.filter((j) => j.kind === "REMINDER" && j.status === "pending").sort((a, b) => a.runAt.localeCompare(b.runAt))[0];

  async function send() {
    const message = custom.trim() || SCENARIOS.find((s) => s.id === scenario)?.message || "";
    const r = await post<{ result: { code: string; message: string; classification: EventDto["inbound"][number]["classification"]; source: string | null }; event: EventDto }>(`/api/events/${encodeURIComponent(ev.config.eventId)}/replies`, { guest_id: gid, message });
    if (!r.ok) {
      if (r.body?.event) onEvent(r.body.event);
      return toast("error", r.error.message);
    }
    setLast({ msg: message, cls: r.data.result.classification, source: r.data.result.source, code: r.data.result.message });
    onEvent(r.data.event);
    setCustom("");
  }

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardHeader title="Guest reply simulator" subtitle="Replies go through exactly the same engine path as real inbound email." action={<Badge tone="accent"><Sparkles className="size-3" /> Simulation</Badge>} />
        <div className="space-y-4 p-5 pt-4">
          {!open && <p className="rounded-xl border border-line bg-surface-2 p-3 text-sm text-muted">The RSVP window is {ev.status === "DRAFT" ? "not open yet — start the event first" : "closed. New replies are recorded but ignored"}.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[13px] text-muted">Guest
              <select value={gid} onChange={(e) => setGuestId(e.target.value)} className="focus-ring mt-1 h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm text-fg" data-testid="sim-guest">
                {eligible.map((g) => <option key={g.guestId} value={g.guestId}>{g.guestId} · {g.name}{g.vip ? " ★" : ""}</option>)}
              </select></label>
            <label className="text-[13px] text-muted">Realistic scenario
              <select value={scenario} onChange={(e) => { setScenario(e.target.value); setCustom(""); }} className="focus-ring mt-1 h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm text-fg" data-testid="sim-scenario">
                {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select></label>
          </div>
          <label className="block text-[13px] text-muted">…or write your own reply
            <textarea value={custom} onChange={(e) => setCustom(e.target.value)} rows={3} placeholder={SCENARIOS.find((s) => s.id === scenario)?.message}
              className="focus-ring mt-1 w-full resize-none rounded-xl border border-line bg-surface-2 p-3 text-sm text-fg placeholder:text-muted/60" data-testid="sim-custom" /></label>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={send} disabled={!open || !gid} data-testid="sim-send"><Send className="size-4" /> Send reply</Button>
            <Button onClick={() => act("silent", "/simulate", { action: "non_response", guest_id: gid }, `${gid} will stay silent.`)} disabled={!open || !gid}><UserX className="size-4" /> Stay silent</Button>
            <Button onClick={() => act("autofill", "/simulate", { action: "autofill", seed: 42 }, "Realistic replies generated for guests who hadn't answered (VIPs left silent).")} disabled={!open} loading={busy === "autofill"} data-testid="sim-autofill"><Wand2 className="size-4" /> Generate realistic replies</Button>
          </div>
          {last && (
            <div className="rounded-xl border border-line bg-surface-2 p-4 text-[13.5px]" data-testid="sim-result">
              <div className="text-muted">“{last.msg}”</div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">{last.cls ? <><Badge tone={last.cls.intent === "clear" ? "success" : last.cls.intent === "opt_out" ? "danger" : "warning"}>{last.cls.intent === "opt_out" ? "Opt-out" : last.cls.attendance}</Badge><Badge tone="neutral">+{last.cls.plus_ones}</Badge><Badge tone="accent">{Math.round(last.cls.confidence * 100)}%</Badge>{last.source && <Badge>{last.source}</Badge>}</> : <Badge tone="warning">{last.code}</Badge>}</div>
              {last.cls && <p className="mt-2">{last.cls.reason}</p>}
            </div>
          )}
        </div>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader title="Accelerated clock" subtitle={<>Simulated time <strong className="text-fg tabular">{fmtTime(ev.now)}</strong> · window closes {fmtTime(ev.closesAt)}</>} />
        <div className="space-y-4 p-5 pt-4">
          <div className="grid grid-cols-3 gap-2">{[5, 15, 30].map((mins) => <Button key={mins} onClick={() => act(`adv${mins}`, "/advance-time", { minutes: mins }, `Clock advanced ${mins} minutes.`)} disabled={!open} loading={busy === `adv${mins}`} data-testid={`advance-${mins}`}><FastForward className="size-3.5" /> +{mins}m</Button>)}</div>
          <Button className="w-full" onClick={() => act("rem", "/simulate", { action: "trigger_reminders" })} disabled={!open || !nextReminder} loading={busy === "rem"} data-testid="trigger-reminders"><Clock className="size-4" /> {nextReminder ? `Jump to reminder ${nextReminder.round} (${fmtTime(nextReminder.runAt)})` : "No reminders left"}</Button>
          <Button variant="danger" className="w-full" onClick={() => act("close", "/close", {}, "RSVP window closed. Final report sent to the host.")} disabled={!open} loading={busy === "close"}><Lock className="size-4" /> Close RSVP window now</Button>
          <ul className="space-y-1.5 text-[12.5px] text-muted">{ev.jobs.map((j) => <li key={j.id} className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-1.5"><span>{j.kind === "CLOSE" ? "Close window & report" : `Reminder ${j.round}`}</span><span className="flex items-center gap-2 tabular">{fmtTime(j.runAt)}<Badge tone={j.status === "done" ? "success" : j.status === "skipped" ? "neutral" : "warning"}>{j.status}</Badge></span></li>)}</ul>
          <p className="text-[12px] leading-relaxed text-muted">Scheduled jobs are persisted with idempotency keys. Advancing the clock runs them in order — no timers.</p>
        </div>
      </Card>
    </div>
  );
}

// ───────────────────────── report ─────────────────────────
function ReportTab({ ev, onClose, busy }: { ev: EventDto; onClose: () => void; busy: boolean }) {
  const [copied, setCopied] = useState(false);
  if (ev.status !== "CLOSED" || !ev.report)
    return <div className="mt-4"><EmptyState icon={<Inbox className="size-5" />} title="The final report isn't ready yet" body="The host receives one email with a line per guest, the total headcount and a dietary summary when the RSVP window closes." action={ev.status === "RUNNING" ? <Button variant="primary" loading={busy} onClick={onClose}><Lock className="size-4" /> Close RSVP window now</Button> : undefined} /></div>;
  const mail = ev.outbound.find((o) => o.kind === "FINAL_REPORT");
  const esc = ev.outbound.filter((o) => o.kind === "ESCALATION");
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardHeader title="Final headcount email" subtitle={<>To <strong className="text-fg">{ev.config.hostEmail}</strong> · {mail?.status === "simulated" ? "simulated delivery" : mail?.status}</>}
          action={<Button size="sm" onClick={() => { void navigator.clipboard?.writeText(ev.report!.body); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}</Button>} />
        <div className="p-5 pt-4">
          <div className="mb-2 text-[12.5px] text-muted">Subject</div>
          <div className="mb-4 rounded-lg bg-surface-2 px-3 py-2 font-mono text-[13px]" data-testid="report-subject">{ev.report.subject}</div>
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-line bg-black/30 p-4 font-mono text-[12.5px] leading-relaxed" data-testid="report-body">{ev.report.body}</pre>
        </div>
      </Card>
      <div className="space-y-4 lg:col-span-2">
        <Card className="p-5"><Stat label="Total headcount" value={ev.report.totalHeadcount} hint={`of ${ev.config.venueCapacity} seats · includes plus-ones`} tone="accent" /></Card>
        <Card><CardHeader title="Escalations to the host" subtitle="VIPs without a clear reply were left out of the headcount." />
          <ul className="space-y-2 p-5 pt-3">{esc.length ? esc.map((o) => <li key={o.id} className="rounded-xl border border-line bg-surface-2 p-3 text-[13px]"><div className="flex items-center justify-between"><span className="font-mono text-[12px]">{o.subject}</span><Mail className="size-3.5 text-muted" /></div><p className="mt-1.5 text-muted">{o.text.split("\n")[0]}</p></li>) : <li className="text-sm text-muted">No VIP was left unresolved.</li>}</ul></Card>
        <Card className="p-5 text-[13px] text-muted"><div className="mb-1 flex items-center gap-1.5 font-medium text-fg">Reproducible <Tip text="The report is generated purely from the saved guests and allocations, so regenerating it always yields the same text."><span className="grid size-4 place-items-center rounded-full border border-line text-[10px]">?</span></Tip></div>This email is generated from persisted event state. The platform never contacts the caterer — forward it yourself.</Card>
      </div>
    </div>
  );
}
