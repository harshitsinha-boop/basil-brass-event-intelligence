"use client";
import { Crown, FlaskConical, Plus, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { EventPicker, useSelectedEvent, VipBadge } from "@/components/event-widgets";
import { PageHeader } from "@/components/shell";
import { Badge, Button, Card, CardHeader, EmptyState, Segments, Skeleton, Stat, Tip, cn } from "@/components/ui";
import { apiCall, fmtTime, useApi } from "@/lib/client/api";
import type { EventDto } from "@/lib/services/event-service";
import type { Allocation } from "@/lib/types";

interface WhatIf { capacity: number; allocations: Allocation[]; seatsUsed: number; requestedSeats: number; remaining: number; waitlistedSeats: number }

export default function CapacityPlanner() {
  const sel = useSelectedEvent();
  const detail = useApi<{ event: EventDto }>(sel.eventId ? `/api/events/${encodeURIComponent(sel.eventId)}` : null, { refreshMs: 4000 });
  const ev = detail.data?.event;
  const [cap, setCap] = useState<number | null>(null);
  const [extra, setExtra] = useState<{ seats: number; vip: boolean }[]>([]);
  const [whatIf, setWhatIf] = useState<WhatIf | null>(null);
  const [newSeats, setNewSeats] = useState(2);
  const [newVip, setNewVip] = useState(false);

  useEffect(() => { setCap(null); setExtra([]); setWhatIf(null); }, [sel.eventId]);
  const official = ev?.config.venueCapacity ?? 0;
  const capacity = cap ?? official;
  const dirty = !!ev && (capacity !== official || extra.length > 0);

  useEffect(() => {
    if (!ev || !dirty) { setWhatIf(null); return; }
    const t = setTimeout(async () => {
      const q = new URLSearchParams({ capacity: String(capacity), extra: extra.map((e) => `${e.seats}${e.vip ? "v" : ""}`).join(",") });
      const r = await apiCall<WhatIf>(`/api/events/${encodeURIComponent(ev.config.eventId)}/capacity?${q}`);
      if (r.ok) setWhatIf(r.data);
    }, 200);
    return () => clearTimeout(t);
  }, [ev?.config.eventId, capacity, extra, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const m = ev?.metrics;
  const allocs: Allocation[] = whatIf?.allocations ?? ev?.allocation.allocations ?? [];
  const seated = allocs.filter((a) => a.decision === "ALLOCATED");
  const waitlisted = allocs.filter((a) => a.decision === "WAITLISTED");
  const used = whatIf?.seatsUsed ?? m?.confirmedSeats ?? 0;
  const vipSeats = seated.filter((a) => a.vip).reduce((s, a) => s + a.allocatedSeats, 0);
  const waitSeats = waitlisted.reduce((s, a) => s + a.requestedSeats, 0);
  const nameOf = (id: string) => (id.startsWith("HYPO") ? `Hypothetical party ${id.split("-")[1]}` : ev?.guests.find((g) => g.guestId === id)?.name ?? id);

  return (
    <>
      <PageHeader title="Capacity planner" description="Every seat accounted for. VIP parties are seated first, then others in reply order; parties are never split and the venue is never over capacity."
        actions={<EventPicker events={sel.events} value={sel.eventId} onChange={sel.select} />} />
      {(sel.loading || detail.loading) && <Skeleton className="h-64" />}
      {!sel.loading && !sel.events.length && <EmptyState icon={<Users className="size-5" />} title="No event selected" body="Once an event has confirmed guests, you'll see how seats are allocated and what changes if capacity moves." />}
      {ev && m && (
        <div className="space-y-5">
          <Card className="p-5">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
              <Stat label="Venue capacity" value={capacity} hint={dirty ? `official ${official}` : "seats"} />
              <Stat label="Requested seats" value={whatIf?.requestedSeats ?? m.requestedSeats} hint="guests + plus-ones" tip="Seats asked for by attending parties, before capacity is applied." />
              <Stat label="Allocated" value={used} hint={ev.allocation.projected ? "projected" : "final"} tone="accent" />
              <Stat label="Remaining" value={Math.max(0, capacity - used)} hint="open seats" tone="success" />
              <Stat label="Waitlisted" value={waitSeats} hint={`${waitlisted.length} part${waitlisted.length === 1 ? "y" : "ies"}`} tone={waitSeats ? "warning" : undefined} />
            </div>
            <div className="mt-5">
              <div className="mb-1.5 flex justify-between text-[12.5px] text-muted"><span>Capacity utilisation {dirty && <Badge tone="accent" className="ml-1">what-if</Badge>}</span><span className="tabular">{used}/{capacity} seats · VIP {vipSeats}</span></div>
              <Segments height={16} parts={[{ value: vipSeats, color: "#c9a24b", label: "VIP seats" }, { value: used - vipSeats, color: "#648CFF", label: "Other seats" }, { value: Math.max(0, capacity - used), color: "#262626", label: "Open seats" }]} />
              <div className="mt-2 flex flex-wrap gap-4 text-[12.5px] text-muted"><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-[#c9a24b]" />VIP</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-accent" />Other guests</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-[#262626] ring-1 ring-white/10" />Open</span>{waitSeats > 0 && <span className="text-warning">+{waitSeats} seats waitlisted (do not fit)</span>}</div>
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader title="Allocation order" subtitle="Seats are handed out in this order. A party that doesn't fit is waitlisted whole; a smaller party later may still fit." />
              {allocs.length === 0 ? <div className="p-5 pt-3 text-sm text-muted">No attending parties yet. Confirmations will queue up here in priority order.</div> : (
                <ol className="space-y-2 p-5 pt-4" data-testid="allocation-order">
                  {allocs.map((a) => (
                    <li key={a.guestId} className={cn("rounded-xl border p-3.5", a.decision === "WAITLISTED" ? "border-warning/30 bg-warning/[0.05]" : a.vip ? "border-[#c9a24b]/35 bg-[#c9a24b]/[0.05]" : "border-line bg-surface-2", a.guestId.startsWith("HYPO") && "ring-1 ring-accent/40")}>
                      <div className="flex items-center gap-3">
                        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/8 text-xs font-semibold tabular">{a.order}</span>
                        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-medium">{nameOf(a.guestId)}</span>{a.vip && <VipBadge />}<span className="text-[12px] text-muted">party of {a.requestedSeats}</span></div></div>
                        <Badge tone={a.decision === "ALLOCATED" ? "success" : "warning"}>{a.decision === "ALLOCATED" ? `${a.allocatedSeats} seats` : "Waitlisted"}</Badge>
                      </div>
                      <p className="mt-1.5 pl-10 text-[12.5px] text-muted">{a.reason}</p>
                    </li>
                  ))}
                </ol>
              )}
            </Card>

            <div className="min-w-0 space-y-5 lg:col-span-2">
              <Card>
                <CardHeader title={<span className="flex items-center gap-2"><FlaskConical className="size-4 text-accent-2" />Capacity what-if</span>} subtitle="Explore changes without touching the official allocation or report." />
                <div className="space-y-4 p-5 pt-4">
                  <label className="block text-[13px] text-muted"><span className="flex justify-between"><span>Venue capacity</span><span className="tabular text-fg">{capacity}</span></span>
                    <input type="range" min={1} max={Math.max(official * 2, (m.requestedSeats || 10) + 20)} value={capacity} onChange={(e) => setCap(Number(e.target.value))} className="mt-2 w-full accent-[#648CFF]" aria-label="What-if capacity" data-testid="whatif-capacity" /></label>
                  <div>
                    <div className="mb-1.5 flex items-center gap-1 text-[13px] text-muted">Add a hypothetical party <Tip text="Imagine more guests asking for seats. Hypothetical parties reply last."><span className="grid size-4 place-items-center rounded-full border border-line text-[10px]">?</span></Tip></div>
                    <div className="flex items-center gap-2">
                      <input type="number" min={1} max={20} value={newSeats} onChange={(e) => setNewSeats(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} className="focus-ring h-9 w-16 rounded-lg border border-line bg-surface-2 px-2 text-sm" aria-label="Seats in party" />
                      <label className="flex items-center gap-1.5 text-[13px] text-muted"><input type="checkbox" checked={newVip} onChange={(e) => setNewVip(e.target.checked)} className="accent-[#c9a24b]" /> <Crown className="size-3.5" />VIP</label>
                      <Button size="sm" onClick={() => setExtra((x) => [...x, { seats: newSeats, vip: newVip }])}><Plus className="size-3.5" /> Add</Button>
                    </div>
                    {extra.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{extra.map((e, i) => <Badge key={i} tone={e.vip ? "vip" : "accent"}>{e.seats} seats{e.vip ? " · VIP" : ""}<button aria-label="Remove" onClick={() => setExtra((x) => x.filter((_, j) => j !== i))}><X className="size-3" /></button></Badge>)}</div>}
                  </div>
                  {dirty ? (
                    <div className="space-y-2 rounded-xl border border-accent/25 bg-accent/[0.06] p-3 text-[13px]" data-testid="whatif-result">
                      <div className="flex justify-between"><span className="text-muted">Seats used</span><span className="tabular">{m.confirmedSeats} → <strong>{whatIf?.seatsUsed ?? "…"}</strong></span></div>
                      <div className="flex justify-between"><span className="text-muted">Waitlisted seats</span><span className="tabular">{m.waitlistedSeats} → <strong>{whatIf?.waitlistedSeats ?? "…"}</strong></span></div>
                      <p className="text-[12px] text-muted">What-if only. The official report is unchanged.</p>
                      <Button size="sm" variant="ghost" onClick={() => { setCap(null); setExtra([]); }}>Reset what-if</Button>
                    </div>
                  ) : <p className="text-[12.5px] text-muted">Move the slider or add a party to preview the effect.</p>}
                </div>
              </Card>
              <Card className="p-5 text-[13px] leading-relaxed text-muted"><h4 className="mb-2 text-sm font-semibold text-fg">The rules, in plain English</h4>
                <ol className="list-decimal space-y-1 pl-4"><li>VIP parties first, earliest reply first.</li><li>Then everyone else, earliest reply first.</li><li>A guest and their plus-ones are one party; plus-ones use seats.</li><li>A party never splits. If it doesn't fit, it's waitlisted whole.</li><li>The venue is never over capacity.</li></ol></Card>
            </div>
          </div>

          <Card>
            <CardHeader title="Guest allocation" subtitle="Who is seated, who is waitlisted, and why." />
            <div className="overflow-x-auto p-2"><table className="w-full min-w-[560px] text-sm"><thead className="text-left text-[11px] uppercase tracking-wider text-muted"><tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Guest</th><th className="px-3 py-2">Reply</th><th className="px-3 py-2">Party</th><th className="px-3 py-2">Seats</th><th className="px-3 py-2">Decision</th></tr></thead>
              <tbody>{allocs.map((a) => { const g = ev.guests.find((x) => x.guestId === a.guestId); return <tr key={a.guestId} className="border-t border-line"><td className="px-3 py-2.5 text-muted tabular">{a.order}</td><td className="px-3 py-2.5">{nameOf(a.guestId)} {a.vip && <VipBadge />}</td><td className="px-3 py-2.5 text-muted tabular">{g ? fmtTime(g.confirmedAt) : "—"}</td><td className="px-3 py-2.5 tabular">{a.requestedSeats}</td><td className="px-3 py-2.5 tabular">{a.allocatedSeats}</td><td className="px-3 py-2.5"><Badge tone={a.decision === "ALLOCATED" ? "success" : "warning"}>{a.decision === "ALLOCATED" ? "Seated" : "Waitlisted"}</Badge></td></tr>; })}
                {!allocs.length && <tr><td colSpan={6} className="px-3 py-8 text-center text-muted">No attending guests yet.</td></tr>}</tbody></table></div>
          </Card>
        </div>
      )}
    </>
  );
}
