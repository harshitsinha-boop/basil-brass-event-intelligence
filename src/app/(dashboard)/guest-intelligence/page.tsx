"use client";
import { Brain, CheckCircle2, MailQuestion, ShieldAlert, Sparkles, UserMinus, XCircle } from "lucide-react";
import { useState } from "react";
import { EventPicker, useSelectedEvent, VipBadge } from "@/components/event-widgets";
import { PageHeader } from "@/components/shell";
import { Badge, Bar, Button, Card, CardHeader, EmptyState, ErrorNote, Skeleton, Tabs, useToast, cn } from "@/components/ui";
import { fmtTime, post, useApi } from "@/lib/client/api";
import type { EventDto } from "@/lib/services/event-service";
import type { Classification, Guest, InboundMessage } from "@/lib/types";

const SOURCE: Record<string, string> = { gemini: "Gemini", "simulation-heuristic": "Simulation interpreter", "heuristic-fallback": "Fallback interpreter (Gemini unavailable)", "opt-out-guard": "Opt-out safeguard" };

export function nextAction(m: { classification: Classification | null; processing: string; note: string | null }, g?: Guest | null): string {
  const c = m.classification;
  if (!c) return m.processing === "pending_ai" ? "Queued — will be interpreted automatically when the AI is reachable. No guess made." : (m.note ?? "No action taken.");
  if (c.intent === "opt_out") return "Opt-out recorded. All future invitations, reminders and clarifications are suppressed.";
  if (c.intent === "unclear" || c.attendance === "unclear") {
    if (g?.status === "CLARIFICATION_REQUIRED") return "One clarification email sent. If the answer is still unclear it counts as not attending.";
    if (g?.resolutionReason === "unclear_after_clarification") return "Still unclear after clarification — counted as not attending (NO_REPLY).";
    return "No change: the guest had already answered, so an unclear follow-up is ignored.";
  }
  if (c.attendance === "declined") return "Decline recorded. This guest will not be emailed again.";
  return `Seat request noted for a party of ${1 + c.plus_ones}. Seats are allocated when the window closes (VIPs first).`;
}

export function InterpretationCard({ message, cls, source, guest, action, at }: { message: string; cls: Classification | null; source: string | null; guest?: Guest | null; action: string; at?: string }) {
  const unclear = cls && (cls.intent === "unclear" || cls.attendance === "unclear");
  const optout = cls?.intent === "opt_out";
  const tone = !cls ? "neutral" : optout ? "danger" : unclear ? "warning" : cls.attendance === "attending" ? "success" : "neutral";
  const Icon = !cls ? Sparkles : optout ? UserMinus : unclear ? MailQuestion : cls.attendance === "attending" ? CheckCircle2 : XCircle;
  const label = !cls ? "Awaiting interpretation" : optout ? "Opt-out" : unclear ? "Unclear — needs clarification" : cls.attendance === "attending" ? "Attending" : "Declined";
  return (
    <article className={cn("rounded-2xl border bg-surface p-5", unclear ? "border-dashed border-warning/50 bg-warning/[0.04]" : "border-line")} data-testid="interpretation">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
        <div className="flex items-center gap-2">{guest && <><span className="font-medium text-fg">{guest.name}</span><span className="font-mono text-[11px]">{guest.guestId}</span>{guest.vip && <VipBadge />}</>}</div>
        <div className="flex items-center gap-2">{source && <Badge>{SOURCE[source] ?? source}</Badge>}{at && <span>{fmtTime(at, true)}</span>}</div>
      </div>
      <blockquote className="mt-3 rounded-xl border-l-2 border-white/20 bg-surface-2 px-4 py-3 text-[14.5px] leading-relaxed">“{message}”</blockquote>
      <div className="mt-4 grid gap-4 sm:grid-cols-4">
        <div><div className="mb-1 text-[11px] uppercase tracking-wider text-muted">Attendance intent</div><Badge tone={tone} className="py-1 text-[12px]"><Icon className="size-3.5" />{label}</Badge></div>
        <div><div className="mb-1 text-[11px] uppercase tracking-wider text-muted">Plus-ones</div><div className="text-xl font-semibold tabular">{cls ? cls.plus_ones : "—"}</div></div>
        <div className="sm:col-span-2"><div className="mb-1 flex justify-between text-[11px] uppercase tracking-wider text-muted"><span>AI confidence</span><span className="tabular text-fg">{cls ? `${Math.round(cls.confidence * 100)}%` : "—"}</span></div><Bar value={cls?.confidence ?? 0} color={!cls ? "#444" : cls.confidence >= 0.8 ? "#22C55E" : cls.confidence >= 0.6 ? "#F59E0B" : "#EF4444"} /></div>
      </div>
      <div className="mt-4"><div className="mb-1.5 text-[11px] uppercase tracking-wider text-muted">Dietary requirements</div>
        {cls?.dietary_requirements.length ? <div className="flex flex-wrap gap-1.5">{cls.dietary_requirements.map((d, i) => <Badge key={i} tone={d.type === "allergy" ? "danger" : "accent"}>{d.type === "allergy" && <ShieldAlert className="size-3" />}{d.requirement} · {d.person === "guest" ? "guest" : "plus-one"}</Badge>)}</div> : <span className="text-[13px] text-muted">None mentioned.</span>}</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-surface-2 p-3"><div className="mb-1 text-[11px] uppercase tracking-wider text-muted">Classification explanation</div><p className="text-[13.5px]">{cls?.reason ?? "—"}</p></div>
        <div className="rounded-xl bg-accent/[0.07] p-3 ring-1 ring-accent/15"><div className="mb-1 text-[11px] uppercase tracking-wider text-accent-2">Recommended next action</div><p className="text-[13.5px]">{action}</p></div>
      </div>
    </article>
  );
}

const EXAMPLES = ["Absolutely! My wife will join me. I'm vegetarian, but she has a nut allergy.", "Maybe. I'll let you know.", "Please remove me from the mailing list.", "I'll bring my spouse and two children.", "Yes, but I need a gluten-free meal."];

export default function GuestIntelligence() {
  const sel = useSelectedEvent();
  const [tab, setTab] = useState<"ai" | "diet" | "try">("ai");
  const detail = useApi<{ event: EventDto }>(sel.eventId ? `/api/events/${encodeURIComponent(sel.eventId)}` : null, { refreshMs: 4000 });
  const ev = detail.data?.event;

  return (
    <>
      <PageHeader title="Guest intelligence" description="How free-text replies become structured facts — and what the platform does about them. AI reads the words; business rules decide the outcome."
        actions={<EventPicker events={sel.events} value={sel.eventId} onChange={sel.select} />} />
      <Tabs value={tab} onChange={setTab} items={[{ id: "ai", label: "Reply interpretation", count: ev?.inbound.length }, { id: "diet", label: "Dietary" }, { id: "try", label: "Try a message" }]} />
      <div className="mt-5">
        {tab === "try" && <Playground />}
        {tab !== "try" && (sel.loading || detail.loading) && <Skeleton className="h-48" />}
        {tab !== "try" && !sel.loading && !sel.events.length && <EmptyState icon={<Brain className="size-5" />} title="No events to analyse yet" body="Create an event or run the demo scenario from the Command Centre. Replies appear here as guests respond." />}
        {tab === "ai" && ev && (ev.inbound.length ? (
          <div className="space-y-4">{[...ev.inbound].reverse().map((m: InboundMessage) => <InterpretationCard key={m.id} message={m.body} cls={m.classification} source={m.classifierSource} guest={ev.guests.find((g) => g.guestId === m.guestId)} action={nextAction(m, ev.guests.find((g) => g.guestId === m.guestId))} at={m.receivedAt} />)}</div>
        ) : <EmptyState icon={<Brain className="size-5" />} title="No replies yet" body="When guests answer, each message is shown here with the detected intent, plus-ones, dietary needs and confidence. Try the “Try a message” tab to see it work now." />)}
        {tab === "diet" && ev && <Dietary ev={ev} />}
      </div>
    </>
  );
}

function Playground() {
  const [text, setText] = useState(EXAMPLES[0]);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ classification: Classification; source: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  async function run(t = text) {
    setBusy(true); setErr(null);
    const r = await post<{ classification: Classification; source: string }>("/api/classify", { message: t });
    setBusy(false);
    if (!r.ok) { setErr(r.error.message); toast("error", r.error.message); return; }
    setOut(r.data);
  }
  const fake = { classification: out?.classification ?? null, processing: "processed", note: null };
  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Card className="lg:col-span-2">
        <CardHeader title="Try a guest reply" subtitle="Nothing is saved or sent — this only shows how a message is interpreted." />
        <div className="space-y-3 p-5 pt-4">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} aria-label="Guest message" className="focus-ring w-full resize-none rounded-xl border border-line bg-surface-2 p-3 text-sm" data-testid="playground-input" />
          <Button variant="primary" loading={busy} disabled={!text.trim()} onClick={() => run()} data-testid="playground-run"><Sparkles className="size-4" /> Interpret</Button>
          <div className="flex flex-wrap gap-1.5">{EXAMPLES.map((e) => <button key={e} onClick={() => { setText(e); void run(e); }} className="focus-ring rounded-full border border-line px-2.5 py-1 text-left text-[12px] text-muted hover:text-fg">{e.length > 38 ? e.slice(0, 38) + "…" : e}</button>)}</div>
        </div>
      </Card>
      <div className="lg:col-span-3">
        {err && <ErrorNote message={err} />}
        {out ? <InterpretationCard message={text} cls={out.classification} source={out.source} action={nextAction(fake)} />
          : <EmptyState icon={<Brain className="size-5" />} title="Interpretation appears here" body="Pick an example or type your own — including tricky ones like “maybe” or “please remove me from the list”." />}
        {out && <details className="mt-3 rounded-xl border border-line bg-surface p-4 text-[12.5px]"><summary className="cursor-pointer text-muted">Structured JSON (schema-validated)</summary><pre className="mt-3 overflow-x-auto font-mono text-[12px]">{JSON.stringify(out.classification, null, 2)}</pre></details>}
      </div>
    </div>
  );
}

function Dietary({ ev }: { ev: EventDto }) {
  const d = ev.dietary;
  const allergyCount = d.allergyAlerts.length;
  if (!d.admitted.length && !d.waitlisted.length)
    return <EmptyState title="No dietary requirements yet" body="Requirements are extracted from guest replies — for example “I'm Jain” or “she has a nut allergy” — and grouped here for the people who are admitted." />;
  return (
    <div className="space-y-5">
      {d.projected && <p className="rounded-xl border border-line bg-surface px-4 py-3 text-[13px] text-muted">Showing a <strong className="text-fg">projection</strong> of admitted guests from current replies. It is finalised when the RSVP window closes.</p>}
      {allergyCount > 0 && (
        <div role="alert" className="rounded-2xl border border-danger/35 bg-danger/[0.07] p-5">
          <div className="flex items-center gap-2 font-semibold text-danger"><ShieldAlert className="size-5" /> {allergyCount} allergy alert{allergyCount > 1 ? "s" : ""} among admitted guests</div>
          <p className="mt-1 text-[13px] text-muted">Allergies are always treated as medically significant, never as preferences.</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">{d.allergyAlerts.map((a, i) => <li key={i} className="rounded-xl bg-black/25 px-3 py-2 text-[13.5px]"><span className="font-medium">{a.name}</span> <span className="font-mono text-[11px] text-muted">{a.guestId}</span><div className="text-danger">{a.requirement} <span className="text-muted">· {a.person === "guest" ? "guest" : "plus-one"}</span></div></li>)}</ul>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {d.admitted.map((g) => (
          <Card key={g.category} className={cn("p-5", g.allergy && "border-danger/30")} >
            <div className="flex items-start justify-between"><h3 className="font-semibold">{g.category}</h3><Badge tone={g.allergy ? "danger" : "accent"}>{g.allergy ? "Allergy" : "Requirement"}</Badge></div>
            <div className="mt-2 text-3xl font-semibold tabular">{g.people}<span className="ml-1.5 text-sm font-normal text-muted">{g.people === 1 ? "person" : "people"}</span></div>
            <ul className="mt-3 space-y-1.5 text-[13px]">{g.entries.map((e, i) => <li key={i} className="flex justify-between gap-3"><span>{e.name}{e.person === "plus_one" && <span className="text-muted"> (plus-one)</span>}</span><span className="text-muted">{e.requirement}</span></li>)}</ul>
          </Card>
        ))}
      </div>
      {d.waitlisted.length > 0 && (
        <Card className="border-dashed p-5"><h3 className="font-semibold">Waitlisted &amp; unallocated requests</h3><p className="mt-1 text-[13px] text-muted">Not included in the headcount or the host report's dietary summary.</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">{d.waitlisted.flatMap((g) => g.entries).map((e, i) => <li key={i} className="flex justify-between rounded-lg bg-surface-2 px-3 py-2 text-[13px]"><span>{e.name}</span><span className="text-muted">{e.requirement}</span></li>)}</ul></Card>
      )}
    </div>
  );
}
