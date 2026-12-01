"use client";
import { BarChart3, Info } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EventPicker, RiskBadge, SampleBadge, useSelectedEvent } from "@/components/event-widgets";
import { PageHeader } from "@/components/shell";
import { Badge, Bar as Meter, Card, CardHeader, EmptyState, Skeleton, Stat } from "@/components/ui";
import { fmtINR, pct, useApi } from "@/lib/client/api";
import type { FinancialImpact } from "@/lib/analytics/metrics";
import type { EventDto } from "@/lib/services/event-service";

interface Portfolio { financial: FinancialImpact; totals: { invitations: number; reminders: number; clarifications: number; interpreted: number; exceptions: number; escalations: number } }
const tip = { background: "#202020", border: "1px solid rgba(255,255,255,.08)", borderRadius: 12, color: "#f5f5f5", fontSize: 12 };

function Section({ n, title, blurb, children }: { n: number; title: string; blurb: string; children: React.ReactNode }) {
  return <section className="mt-8"><div className="mb-3 flex items-baseline gap-3"><span className="font-mono text-xs text-accent-2">0{n}</span><div><h2 className="text-lg font-semibold tracking-tight">{title}</h2><p className="text-sm text-muted">{blurb}</p></div></div>{children}</section>;
}
const Chart = ({ title, line, children }: { title: string; line: string; children: React.ReactNode }) => (
  <figure><figcaption className="text-[13px] font-medium">{title}</figcaption><p className="mb-2 text-[12.5px] text-muted">{line}</p>{children}</figure>
);

export default function Insights() {
  const sel = useSelectedEvent();
  const detail = useApi<{ event: EventDto }>(sel.eventId ? `/api/events/${encodeURIComponent(sel.eventId)}` : null, { refreshMs: 5000 });
  const port = useApi<Portfolio>("/api/portfolio", { refreshMs: 8000 });
  const ev = detail.data?.event;
  const p = port.data;
  const f = p?.financial;

  if (!sel.loading && !sel.events.length)
    return <><PageHeader title="Insights" description="RSVP intelligence, a transparent risk score, financial context and operational efficiency." /><EmptyState icon={<BarChart3 className="size-5" />} title="Insights need an event" body="Run the demo scenario or start an event — every number here is derived from real event data (or clearly labelled sample data)." /></>;

  const m = ev?.metrics;
  const risk = ev?.risk;
  const answered = m ? m.responded : 0;
  const funnel = m ? [{ name: "Invited", v: m.total }, { name: "Replied", v: answered }, { name: "Clear answer", v: m.attendingGuests + (m.byStatus.DECLINED ?? 0) + (m.byStatus.WAITLISTED ?? 0) }, { name: "Attending", v: m.attendingGuests + (m.byStatus.WAITLISTED ?? 0) }, { name: "Seated", v: m.attendingGuests }] : [];
  const riskColor = risk?.category === "HIGH" ? "#EF4444" : risk?.category === "MODERATE" ? "#F59E0B" : "#22C55E";

  return (
    <>
      <PageHeader title="Insights" description="A compact intelligence layer: what guests are doing, how risky the event is, what that could cost, and how much work was automated." actions={<EventPicker events={sel.events} value={sel.eventId} onChange={sel.select} />} />
      {(!ev || !p) && <Skeleton className="h-72" />}
      {ev && m && risk && p && f && (
        <>
          {ev.isSample && <div className="mb-2 flex items-center gap-2 text-[13px] text-muted"><SampleBadge /> These figures come from simulated sample data.</div>}
          <Section n={1} title="RSVP intelligence" blurb={`How guests responded to ${ev.config.eventName}.`}>
            <div className="grid gap-4 lg:grid-cols-5">
              <Card className="p-5 lg:col-span-2"><div className="grid grid-cols-2 gap-5">
                <Stat label="Response rate" value={pct(m.responded / Math.max(1, m.total))} hint={`${m.responded} of ${m.total} replied`} tip="Guests who sent any reply, clear or not." />
                <Stat label="Confirmed attendance" value={m.attendingGuests} hint={`${m.confirmedSeats} seats incl. plus-ones`} tone="success" />
                <Stat label="Non-response" value={pct(m.pending / Math.max(1, m.total))} hint={`${m.pending} silent`} tone={m.pending ? "warning" : undefined} tip="Guests still silent. At closure they become NO_REPLY." />
                <Stat label="Clarification rate" value={pct(m.clarificationsSent / Math.max(1, m.total))} hint={`${m.clarificationsSent} unclear replies`} />
                <Stat label="VIP response rate" value={m.vipTotal ? pct(m.vipResponded / m.vipTotal) : "—"} hint={`${m.vipResponded} of ${m.vipTotal} VIPs`} tone={m.vipTotal && m.vipResponded < m.vipTotal ? "warning" : undefined} />
              </div></Card>
              <Card className="p-5 lg:col-span-3"><Chart title="Response funnel" line="How many guests make it from invitation to a seat.">
                <div className="h-56"><ResponsiveContainer><BarChart data={funnel} layout="vertical" margin={{ left: 12, right: 12 }}><CartesianGrid horizontal={false} stroke="rgba(255,255,255,.06)" /><XAxis type="number" tick={{ fill: "#969696", fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} /><YAxis type="category" dataKey="name" tick={{ fill: "#969696", fontSize: 12 }} axisLine={false} tickLine={false} width={96} /><Tooltip contentStyle={tip} cursor={{ fill: "rgba(255,255,255,.04)" }} /><Bar dataKey="v" radius={[0, 8, 8, 0]} barSize={20}>{funnel.map((_, i) => <Cell key={i} fill={["#3a4a7a", "#4d6bc4", "#648CFF", "#8C9FFF", "#22C55E"][i]} />)}</Bar></BarChart></ResponsiveContainer></div></Chart></Card>
            </div>
          </Section>

          <Section n={2} title="Event risk score" blurb="Transparent and rule-based — the same inputs always give the same score. No AI is involved.">
            <Card className="p-5"><div className="grid gap-6 lg:grid-cols-5">
              <div className="lg:col-span-2">
                <div className="flex items-end gap-3"><div className="text-6xl font-semibold tabular leading-none" style={{ color: riskColor }} data-testid="risk-score">{risk.score}</div><div className="pb-1"><div className="text-sm text-muted">out of 100</div><RiskBadge category={risk.category} /></div></div>
                <div className="relative mt-5 h-2.5 rounded-full" style={{ background: "linear-gradient(90deg,#22C55E 0 25%,#F59E0B 25% 55%,#EF4444 55% 100%)" }}><div className="absolute -top-1 size-4.5 -translate-x-1/2 rounded-full border-2 border-bg bg-white" style={{ left: `${risk.score}%` }} /></div>
                <div className="mt-1.5 flex justify-between text-[11px] text-muted"><span>Low &lt;25</span><span>Moderate 25–54</span><span>High 55+</span></div>
                <p className="mt-5 rounded-xl border border-line bg-surface-2 p-3.5 text-[14px] leading-snug" data-testid="risk-reason">{risk.reason}</p>
              </div>
              <div className="lg:col-span-3"><h3 className="mb-3 text-[13px] font-medium">How the score is built</h3>
                <ul className="space-y-3">{risk.components.map((c) => <li key={c.key}><div className="mb-1 flex justify-between text-[13px]"><span>{c.label} <span className="text-muted">· weight {c.weight}</span></span><span className="tabular text-muted">{c.points.toFixed(1)} pts</span></div><Meter value={c.value} color={c.value > 0.66 ? "#EF4444" : c.value > 0.33 ? "#F59E0B" : "#648CFF"} height={6} /><div className="mt-0.5 text-[12px] text-muted">{c.detail}</div></li>)}</ul></div>
            </div></Card>
          </Section>

          <Section n={3} title="Financial impact" blurb="Historical context, calculated values and estimates are kept apart. No savings are claimed.">
            <div className="grid gap-4 lg:grid-cols-3">
              <Card className="p-5"><Badge tone="neutral">Historical context</Badge><div className="mt-3 text-2xl font-semibold tabular">{fmtINR(f.historical.min)}–{fmtINR(f.historical.max)}</div><p className="mt-1 text-[13px] text-muted">{f.historical.note}</p></Card>
              <Card className="p-5"><Badge tone="accent">Calculated from your events</Badge><div className="mt-3 grid grid-cols-2 gap-4"><Stat label="Events processed" value={f.calculated.eventsProcessed} /><Stat label="Need attention" value={f.calculated.eventsRequiringAttention} tone={f.calculated.eventsRequiringAttention ? "warning" : undefined} /></div>{f.calculated.sampleEvents > 0 && f.calculated.eventsProcessed > 0 && <p className="mt-3 text-[12px] text-muted">Includes {f.calculated.sampleEvents} sample event(s) while no real events exist.</p>}</Card>
              <Card className="border-dashed p-5"><Badge tone="warning">Estimate</Badge><div className="mt-3 text-2xl font-semibold tabular">{fmtINR(f.estimate.exposureMin)}–{fmtINR(f.estimate.exposureMax)}</div><p className="mt-1 text-[13px] text-muted">Potential over-ordering exposure across events needing attention.</p><p className="mt-2 text-[12px] text-muted">Historical-rate baseline for all processed events: {fmtINR(f.estimate.baselineMin)}–{fmtINR(f.estimate.baselineMax)}.</p></Card>
            </div>
            <p className="mt-3 flex items-start gap-2 text-[12.5px] text-muted"><Info className="mt-0.5 size-3.5 shrink-0" />{f.estimate.note} {f.disclaimer}</p>
          </Section>

          <Section n={4} title="Operational efficiency" blurb="How much work the platform handled across all events — without anyone chasing a guest.">
            <Card className="p-5"><div className="grid grid-cols-2 gap-5 md:grid-cols-5">
              <Stat label="Invitations sent" value={p.totals.invitations} />
              <Stat label="Reminders sent" value={p.totals.reminders} />
              <Stat label="Clarifications sent" value={p.totals.clarifications} />
              <Stat label="Replies interpreted" value={p.totals.interpreted} hint="automatically" tone="accent" />
              <Stat label="Open exceptions" value={p.totals.exceptions} hint="need a human" tone={p.totals.exceptions ? "warning" : "success"} tip="Unresolved VIPs, ambiguous replies, failed emails and replies awaiting AI review in running events." />
            </div></Card>
          </Section>
        </>
      )}
    </>
  );
}
