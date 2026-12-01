"use client";
import { ChevronDown, FlaskConical, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { fmtTime, minutesBetween, useApi } from "@/lib/client/api";
import type { toSummary } from "@/lib/services/event-service";
import type { GuestStatus } from "@/lib/types";
import { Badge, Bar, Card, Segments, type Tone, cn } from "./ui";

export type EventSummary = ReturnType<typeof toSummary>;

export const STATUS_META: Record<GuestStatus, { label: string; tone: Tone; color: string }> = {
  INVITED: { label: "Invited", tone: "neutral", color: "#5b5b5b" },
  AWAITING_RESPONSE: { label: "Awaiting reply", tone: "warning", color: "#F59E0B" },
  ATTENDING: { label: "Attending", tone: "success", color: "#22C55E" },
  DECLINED: { label: "Declined", tone: "neutral", color: "#7a7a7a" },
  CLARIFICATION_REQUIRED: { label: "Clarification", tone: "warning", color: "#d97706" },
  NO_REPLY: { label: "No reply", tone: "neutral", color: "#4a4a4a" },
  WAITLISTED: { label: "Waitlisted", tone: "accent", color: "#648CFF" },
  DO_NOT_CONTACT: { label: "Do not contact", tone: "danger", color: "#EF4444" },
};

export const GuestStatusBadge = ({ status }: { status: GuestStatus }) => <Badge tone={STATUS_META[status].tone}>{STATUS_META[status].label}</Badge>;
export const VipBadge = () => <Badge tone="vip"><Star className="size-3" fill="currentColor" /> VIP</Badge>;
export const SampleBadge = () => <Badge tone="neutral" title="Sample / simulated data"><FlaskConical className="size-3" /> Sample</Badge>;
export const ModeBadge = ({ mode }: { mode: "LIVE" | "SIMULATION" }) => <Badge tone={mode === "LIVE" ? "success" : "accent"}>{mode === "LIVE" ? "LIVE" : "SIMULATION"}</Badge>;
export function EventStatusBadge({ status }: { status: "DRAFT" | "RUNNING" | "CLOSED" }) {
  return <Badge tone={status === "RUNNING" ? "success" : status === "CLOSED" ? "neutral" : "warning"}>{status === "RUNNING" ? "Collecting RSVPs" : status === "CLOSED" ? "Closed" : "Draft"}</Badge>;
}
export const RiskBadge = ({ category }: { category: "LOW" | "MODERATE" | "HIGH" }) => <Badge tone={category === "HIGH" ? "danger" : category === "MODERATE" ? "warning" : "success"}>{category} risk</Badge>;

/** Fetches the event list and tracks which one is selected (URL ?event= → localStorage → first). */
export function useSelectedEvent() {
  const { data, loading, error, reload } = useApi<{ events: EventSummary[] }>("/api/events", { refreshMs: 5000 });
  const [id, setId] = useState<string | null>(null);
  const events = data?.events ?? [];
  useEffect(() => {
    if (!events.length) return;
    const fromUrl = new URLSearchParams(window.location.search).get("event");
    let fromLs: string | null = null;
    try { fromLs = localStorage.getItem("bb:event"); } catch { /* private mode */ }
    setId((cur) => {
      const pick = [cur, fromUrl, fromLs].find((x) => x && events.some((e) => e.eventId === x));
      return pick ?? events[0].eventId;
    });
  }, [events.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const select = (v: string) => {
    setId(v);
    try { localStorage.setItem("bb:event", v); } catch { /* ignore */ }
    const u = new URL(window.location.href);
    u.searchParams.set("event", v);
    window.history.replaceState(null, "", u);
  };
  return { events, eventId: id, select, loading, error, reload, selected: events.find((e) => e.eventId === id) ?? null };
}

export function EventPicker({ events, value, onChange }: { events: EventSummary[]; value: string | null; onChange: (v: string) => void }) {
  if (!events.length) return null;
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">Select event</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value)}
        className="focus-ring h-10 max-w-[280px] appearance-none rounded-xl border border-line bg-surface-2 pl-3.5 pr-9 text-sm text-fg">
        {events.map((e) => <option key={e.eventId} value={e.eventId}>{e.eventId} · {e.eventName}{e.isSample ? " (sample)" : ""}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 size-4 text-muted" aria-hidden />
    </label>
  );
}

export function EventCard({ e }: { e: EventSummary }) {
  const m = e.metrics;
  const answered = m.total - m.pending;
  const closeIn = e.closesAt && e.status === "RUNNING" ? minutesBetween(e.now, e.closesAt) : null;
  return (
    <Link href={`/events/${encodeURIComponent(e.eventId)}`} className="focus-ring group block rounded-[16px]">
      <Card className="h-full p-5 transition-colors group-hover:border-white/15 group-hover:bg-surface-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5"><span className="font-mono text-[11px] tracking-wider text-muted">{e.eventId}</span>{e.isSample && <SampleBadge />}<ModeBadge mode={e.mode} /></div>
            <h3 className="mt-1.5 truncate text-[17px] font-semibold tracking-tight">{e.eventName}</h3>
            <p className="mt-0.5 text-[12.5px] text-muted">{e.startedAt ? `Started ${fmtTime(e.startedAt, true)}` : "Not started"}{closeIn !== null && closeIn > 0 ? ` · closes in ${closeIn} min` : ""}</p>
          </div>
          <EventStatusBadge status={e.status} />
        </div>
        <div className="mt-5 space-y-4">
          <div>
            <div className="mb-1.5 flex justify-between text-[12.5px]"><span className="text-muted">RSVP progress</span><span className="tabular">{answered}/{m.total} answered</span></div>
            <Segments parts={[{ value: m.attendingGuests, color: "#22C55E", label: "Attending" }, { value: m.byStatus.DECLINED ?? 0, color: "#7a7a7a", label: "Declined" }, { value: m.clarification, color: "#d97706", label: "Clarification" }, { value: m.pending, color: "#2a2a2a", label: "Pending" }, { value: (m.byStatus.NO_REPLY ?? 0) + (m.byStatus.DO_NOT_CONTACT ?? 0) + (m.byStatus.WAITLISTED ?? 0), color: "#4a4a4a", label: "Other" }]} />
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-[12.5px]"><span className="text-muted">Confirmed seats</span><span className="tabular">{m.confirmedSeats} / {m.capacity}</span></div>
            <Bar value={m.utilisation} color={m.utilisation > 0.95 ? "#F59E0B" : "#648CFF"} />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px] text-muted">
          <span className="tabular">{m.pending} pending</span><span>·</span>
          {m.vipAttention > 0 ? <Badge tone="vip">{m.vipAttention} VIP need attention</Badge> : <span>No VIP issues</span>}
          <span className="ml-auto"><RiskBadge category={e.risk.category} /></span>
        </div>
      </Card>
    </Link>
  );
}

export function DotLegend({ items }: { items: { label: string; color: string; value?: number }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-muted">
      {items.map((i) => <li key={i.label} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: i.color }} />{i.label}{i.value !== undefined && <span className="tabular text-fg">{i.value}</span>}</li>)}
    </ul>
  );
}

export const cx = cn;
