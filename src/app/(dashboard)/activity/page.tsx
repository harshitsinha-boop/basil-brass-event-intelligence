"use client";
import { Activity, AlertTriangle, Ban, CheckCircle2, Clock, Lock, Mail, MailQuestion, Play, ShieldAlert, Sparkles, UserMinus } from "lucide-react";
import { useMemo, useState, type ComponentType } from "react";
import { PageHeader } from "@/components/shell";
import { Badge, Card, EmptyState, Skeleton, cn } from "@/components/ui";
import { fmtTime, useApi } from "@/lib/client/api";

interface Entry { id: string; at: string; type: string; guestId: string | null; message: string; eventId: string; isSample: boolean; mode: string }
const ICON: Record<string, [ComponentType<{ className?: string }>, string]> = {
  event_started: [Play, "text-success"], event_closed: [Lock, "text-accent-2"], reply_interpreted: [Sparkles, "text-accent-2"], clarification_sent: [MailQuestion, "text-warning"],
  reminder_sent: [Mail, "text-muted"], opt_out: [UserMinus, "text-danger"], vip_escalation: [ShieldAlert, "text-danger"], email_failed: [AlertTriangle, "text-danger"], email_suppressed: [Ban, "text-muted"],
  email_blocked: [Ban, "text-danger"], ai_failure: [AlertTriangle, "text-warning"], ai_recovered: [CheckCircle2, "text-success"], unknown_sender: [Ban, "text-warning"], late_vip_reply: [Clock, "text-warning"], late_reply: [Clock, "text-muted"],
  unclear_after_clarification: [MailQuestion, "text-warning"], guest_error: [AlertTriangle, "text-danger"], needs_review: [AlertTriangle, "text-warning"],
};
const GROUPS: { id: string; label: string; types: string[] }[] = [
  { id: "all", label: "Everything", types: [] },
  { id: "attention", label: "Needs attention", types: ["vip_escalation", "email_failed", "ai_failure", "needs_review", "late_vip_reply", "guest_error", "unknown_sender", "email_blocked"] },
  { id: "comms", label: "Communications", types: ["clarification_sent", "reminder_sent", "email_suppressed", "event_started", "event_closed"] },
  { id: "ai", label: "AI interpretation", types: ["reply_interpreted", "ai_failure", "ai_recovered"] },
];

export default function ActivityLog() {
  const { data, loading } = useApi<{ entries: Entry[]; total: number }>("/api/activity?limit=400", { refreshMs: 4000 });
  const [group, setGroup] = useState("all");
  const [event, setEvent] = useState("all");
  const events = useMemo(() => Array.from(new Set((data?.entries ?? []).map((e) => e.eventId))), [data]);
  const rows = (data?.entries ?? []).filter((e) => (event === "all" || e.eventId === event) && (group === "all" || GROUPS.find((g) => g.id === group)!.types.includes(e.type)));
  return (
    <>
      <PageHeader title="Activity log" description="An audit trail of everything the platform did — every email, interpretation, suppression and escalation — and why." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {GROUPS.map((g) => <button key={g.id} onClick={() => setGroup(g.id)} aria-pressed={group === g.id} className={cn("focus-ring rounded-full border px-3 py-1 text-[12.5px]", group === g.id ? "border-accent/50 bg-accent/12 text-accent-2" : "border-line text-muted hover:text-fg")}>{g.label}</button>)}
        {events.length > 1 && <select value={event} onChange={(e) => setEvent(e.target.value)} aria-label="Filter by event" className="focus-ring ml-auto h-8 rounded-lg border border-line bg-surface-2 px-2 text-[13px]"><option value="all">All events</option>{events.map((e) => <option key={e}>{e}</option>)}</select>}
      </div>
      {loading && <Skeleton className="h-64" />}
      {!loading && !rows.length && <EmptyState icon={<Activity className="size-5" />} title="Nothing here yet" body="Activity appears as soon as an event starts: invitations, replies, reminders, clarifications and the final report." />}
      {rows.length > 0 && (
        <Card><ul className="divide-y divide-line">
          {rows.map((e) => { const [Icon, color] = ICON[e.type] ?? [Activity, "text-muted"]; return (
            <li key={e.id} className="flex items-start gap-3 px-5 py-3.5"><span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-white/5"><Icon className={cn("size-3.5", color)} /></span>
              <div className="min-w-0 flex-1"><p className="text-[13.5px] leading-snug">{e.message}</p><div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-muted"><span className="font-mono">{e.eventId}</span>{e.guestId && <span className="font-mono">{e.guestId}</span>}<span>{e.type.replace(/_/g, " ")}</span>{e.isSample && <Badge>Sample</Badge>}</div></div>
              <time className="shrink-0 text-[12px] text-muted tabular" dateTime={e.at}>{fmtTime(e.at, true)}</time></li>); })}
        </ul></Card>
      )}
    </>
  );
}
