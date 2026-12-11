"use client";
import { AlertTriangle, ArrowRight, CalendarCheck, CheckCircle2, Clock, Play, Plus, RotateCcw, ShieldAlert, Users } from "lucide-react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DotLegend, EventCard, type EventSummary } from "@/components/event-widgets";
import { ModePill, PageHeader } from "@/components/shell";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorNote, LinkButton, Skeleton, Stat, useToast } from "@/components/ui";
import { apiCall, post, useApi } from "@/lib/client/api";
import type { AttentionItem } from "@/lib/analytics/metrics";

interface Portfolio {
  events: EventSummary[];
  attention: AttentionItem[];
  totals: { activeEvents: number; confirmedSeats: number; pendingRsvps: number; needAttention: number };
}

const SEVERITY = { high: { tone: "danger", Icon: ShieldAlert }, medium: { tone: "warning", Icon: AlertTriangle }, low: { tone: "neutral", Icon: Clock } } as const;
const tooltipStyle = { background: "#202020", border: "1px solid rgba(255,255,255,.08)", borderRadius: 12, color: "#f5f5f5", fontSize: 12 };

export default function CommandCentre() {
  const { data, error, loading, reload } = useApi<Portfolio>("/api/portfolio", { refreshMs: 4000 });
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function runDemo(stage: "full" | "interactive") {
    setBusy(stage);
    const r = await post<{ event: { config: { eventId: string } } }>("/api/demo", { stage });
    setBusy(null);
    if (!r.ok) return toast("error", r.error.message);
    toast("success", stage === "full" ? "Sample event ran from invitations to the final report." : "Sample event is live — reply, advance the clock and close it yourself.");
    router.push(`/events/${r.data.event.config.eventId}`);
  }
  async function resetDemo() {
    setBusy("reset");
    const r = await apiCall<{ removed: number }>("/api/demo", { method: "DELETE" });
    setBusy(null);
    if (!r.ok) return toast("error", r.error.message);
    toast("info", `Removed ${r.data.removed} sample event${r.data.removed === 1 ? "" : "s"}. Real events were not touched.`);
    reload();
  }

  const events = data?.events ?? [];
  const live = events.filter((e) => e.status !== "DRAFT");
  const active = events.filter((e) => e.status === "RUNNING");
  const hasSample = events.some((e) => e.isSample);
  const totals = data?.totals;

  const agg = live.reduce((a, e) => {
    const m = e.metrics;
    a.attending += m.attendingGuests; a.declined += m.byStatus.DECLINED ?? 0; a.unclear += m.clarification; a.pending += m.pending;
    a.other += (m.byStatus.NO_REPLY ?? 0) + (m.byStatus.WAITLISTED ?? 0) + (m.byStatus.DO_NOT_CONTACT ?? 0);
    return a;
  }, { attending: 0, declined: 0, unclear: 0, pending: 0, other: 0 });
  const donut = [
    { name: "Attending", value: agg.attending, color: "#22C55E" }, { name: "Declined", value: agg.declined, color: "#7a7a7a" },
    { name: "Clarification", value: agg.unclear, color: "#d97706" }, { name: "Pending", value: agg.pending, color: "#648CFF" }, { name: "No reply / other", value: agg.other, color: "#444" },
  ];
  const answeredPct = (agg.attending + agg.declined + agg.other + agg.unclear) / Math.max(1, agg.attending + agg.declined + agg.unclear + agg.pending + agg.other);
  const barData = live.map((e) => ({ name: e.eventId, Confirmed: e.metrics.attendingGuests, Pending: e.metrics.pending }));
  const capData = live.map((e) => ({ name: e.eventId, pct: Math.round(e.metrics.utilisation * 100), seats: e.metrics.confirmedSeats, cap: e.metrics.capacity }));

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <PageHeader eyebrow={<ModePill />} title="Welcome back" description="Basil & Brass turns a guest list into a reliable headcount: it invites, chases, understands replies, protects capacity and tells the host exactly where things stand."
        actions={<>
          <Button variant="secondary" onClick={() => runDemo("full")} loading={busy === "full"}><Play className="size-4" /> Run Demo Scenario</Button>
          <LinkButton href="/events/new" variant="primary"><Plus className="size-4" /> Create New Event</LinkButton>
        </>} />

      {error && <ErrorNote message={error.message} onRetry={reload} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Active events", value: totals?.activeEvents, hint: "Collecting RSVPs right now", icon: CalendarCheck, tip: "Events that have started and whose RSVP window is still open." },
          { label: "Confirmed seats", value: totals?.confirmedSeats, hint: "Guests plus their plus-ones", icon: CheckCircle2, tone: "success" as const, tip: "Seats allocated to attending parties across all started events." },
          { label: "Pending RSVPs", value: totals?.pendingRsvps, hint: "Guests yet to answer", icon: Clock, tone: "warning" as const, tip: "Guests in open events who have not replied at all." },
          { label: "Need attention", value: totals?.needAttention, hint: "Events with open issues", icon: AlertTriangle, tone: (totals?.needAttention ?? 0) > 0 ? ("danger" as const) : undefined, tip: "Running events with VIPs unanswered, ambiguous replies, failed emails or capacity pressure." },
        ].map((k) => (
          <Card key={k.label} className="p-5">
            {loading ? <><Skeleton className="h-3 w-20" /><Skeleton className="mt-3 h-8 w-14" /></> : <Stat label={k.label} value={k.value ?? 0} hint={k.hint} tone={k.tone} tip={k.tip} />}
          </Card>
        ))}
      </div>

      <section className="mt-9">
        <div className="mb-3 flex items-end justify-between"><div><h2 className="text-lg font-semibold tracking-tight">Active events</h2><p className="text-sm text-muted">Progress, seats and VIP status at a glance.</p></div>
          <LinkButton href="/events" variant="ghost" size="sm">All events <ArrowRight className="size-3.5" /></LinkButton></div>
        {loading ? <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-52" /><Skeleton className="h-52" /></div>
          : events.length === 0 ? (
            <EmptyState icon={<Users className="size-5" />} title="No events yet" body="Upload a guest roster to create your first event — or run the sample scenario to watch a full event play out in under a minute, with no API keys."
              action={<><Button variant="primary" onClick={() => runDemo("full")} loading={busy === "full"}><Play className="size-4" /> Run Demo Scenario</Button><LinkButton href="/events/new">Upload a roster</LinkButton></>} />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">{(active.length ? active : events).slice(0, 6).map((e) => <EventCard key={e.eventId} e={e} />)}</div>
          )}
      </section>

      <div className="mt-9 grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader title="Operational attention" subtitle="Things that need a human, most urgent first." />
          <ul className="space-y-2 p-5 pt-4">
            {loading && <Skeleton className="h-16" />}
            {!loading && !(data?.attention.length) && <li className="rounded-xl border border-line bg-surface-2 p-4 text-sm text-muted">Nothing needs attention. When VIPs go quiet, replies are ambiguous or capacity tightens, it will appear here.</li>}
            {data?.attention.slice(0, 7).map((a, i) => {
              const S = SEVERITY[a.severity];
              return (
                <li key={i}>
                  <a href={a.kind === "gmail" ? "/settings" : `/events/${encodeURIComponent(a.eventId)}`} className="focus-ring flex items-start gap-3 rounded-xl border border-line bg-surface-2 p-3 transition-colors hover:bg-elevated">
                    <S.Icon className={`mt-0.5 size-4 shrink-0 ${a.severity === "high" ? "text-danger" : a.severity === "medium" ? "text-warning" : "text-muted"}`} aria-hidden />
                    <div className="min-w-0 text-[13.5px] leading-snug"><span className="font-mono text-[11px] text-muted">{a.kind === "gmail" ? "Gmail" : a.eventId}</span><div>{a.message}</div></div>
                  </a>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader title="Event performance" subtitle="Where RSVPs and seats stand across started events." />
          {live.length === 0 ? <div className="p-5 pt-4 text-sm text-muted">Charts appear once an event has started.</div> : (
            <div className="grid gap-6 p-5 pt-4 md:grid-cols-2">
              <figure>
                <figcaption className="mb-1 text-[13px] font-medium">RSVP completion</figcaption>
                <p className="mb-2 text-[12.5px] text-muted">Share of invited guests who have given an answer.</p>
                <div className="relative h-44"><ResponsiveContainer><PieChart><Pie data={donut} dataKey="value" innerRadius={52} outerRadius={72} paddingAngle={2} stroke="none">{donut.map((d) => <Cell key={d.name} fill={d.color} />)}</Pie><Tooltip contentStyle={tooltipStyle} /></PieChart></ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><div className="text-2xl font-semibold tabular">{Math.round(answeredPct * 100)}%</div><div className="text-[11px] text-muted">answered</div></div></div></div>
                <DotLegend items={donut.filter((d) => d.value).map((d) => ({ label: d.name, color: d.color, value: d.value }))} />
              </figure>
              <figure>
                <figcaption className="mb-1 text-[13px] font-medium">Confirmed vs pending</figcaption>
                <p className="mb-2 text-[12.5px] text-muted">Attending guests against those still silent, per event.</p>
                <div className="h-44"><ResponsiveContainer><BarChart data={barData} barGap={4}><CartesianGrid vertical={false} stroke="rgba(255,255,255,.06)" /><XAxis dataKey="name" tick={{ fill: "#969696", fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis tick={{ fill: "#969696", fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} width={28} /><Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(255,255,255,.04)" }} /><Bar dataKey="Confirmed" fill="#22C55E" radius={[6, 6, 0, 0]} /><Bar dataKey="Pending" fill="#648CFF" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
              </figure>
              <figure className="md:col-span-2">
                <figcaption className="mb-1 text-[13px] font-medium">Capacity utilisation</figcaption>
                <p className="mb-2 text-[12.5px] text-muted">Confirmed seats as a share of each venue's capacity.</p>
                <div className="h-36"><ResponsiveContainer><BarChart data={capData} layout="vertical" margin={{ left: 8, right: 16 }}><CartesianGrid horizontal={false} stroke="rgba(255,255,255,.06)" /><XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fill: "#969696", fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis type="category" dataKey="name" tick={{ fill: "#969696", fontSize: 11 }} axisLine={false} tickLine={false} width={64} /><Tooltip contentStyle={tooltipStyle} formatter={(v, _n, p) => [`${v}% (${(p.payload as { seats: number }).seats}/${(p.payload as { cap: number }).cap} seats)`, "Utilised"]} cursor={{ fill: "rgba(255,255,255,.04)" }} /><Bar dataKey="pct" radius={[0, 6, 6, 0]} fill="#648CFF" barSize={14} /></BarChart></ResponsiveContainer></div>
              </figure>
            </div>
          )}
        </Card>
      </div>

      {hasSample && (
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-5 py-4 text-sm">
          <div className="flex items-center gap-2 text-muted"><Badge tone="neutral">Sample data</Badge>Sample events are simulated and clearly labelled. Resetting removes them only.</div>
          <div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => runDemo("interactive")} loading={busy === "interactive"}><Play className="size-3.5" /> Interactive demo</Button><Button size="sm" variant="ghost" onClick={resetDemo} loading={busy === "reset"}><RotateCcw className="size-3.5" /> Reset demo</Button></div>
        </div>
      )}
    </motion.div>
  );
}
