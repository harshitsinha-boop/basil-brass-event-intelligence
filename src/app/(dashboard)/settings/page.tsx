"use client";
import { CheckCircle2, Copy, Database, FlaskConical, RotateCcw, XCircle } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/shell";
import { Badge, Button, Card, CardHeader, Skeleton, useToast } from "@/components/ui";
import { apiCall, useApi } from "@/lib/client/api";
import type { IntegrationStatus } from "@/lib/config/env";

interface Cfg { gmailHealth?: { ok: boolean; message: string; checkedAt: string }; integrations: IntegrationStatus[]; liveReady: boolean; store: string; geminiModel: string; features: Record<string, boolean>; sender: string | null; tickUrl: string }
const FEATURES: [string, string, string][] = [
  ["simulation", "Simulation mode", "Virtual inbox, accelerated clock, sample guests. Always available."],
  ["aiInterpretation", "Gemini reply interpretation", "Without a key, simulation uses a deterministic interpreter; LIVE is disabled."],
  ["liveEmail", "Live email via Gmail (send)", "Invitations, reminders, clarifications and the host report."],
  ["liveInbound", "Live inbound replies (Gmail inbox)", "Guest replies are read from the inbox each scheduler tick."],
  ["durableStorage", "Durable storage (Supabase)", "Without it, a local demo store is used — fine for demos, not for production."],
];

export default function SettingsPage() {
  const { data, loading } = useApi<Cfg>("/api/config");
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function reset() {
    setBusy(true);
    const r = await apiCall<{ removed: number }>("/api/demo", { method: "DELETE" });
    setBusy(false);
    toast(r.ok ? "success" : "error", r.ok ? `Removed ${r.data.removed} sample event(s). Real events untouched.` : r.error.message);
  }
  return (
    <>
      <PageHeader title="Settings" description="Which integrations are configured and which features that unlocks. Secret values are never shown here — set them as environment variables." />
      {loading || !data ? <Skeleton className="h-72" /> : (
        <div className="grid gap-5 lg:grid-cols-5">
          <div className="min-w-0 space-y-5 lg:col-span-3">
            <Card>
              <CardHeader title="Integrations" subtitle="Optional ones disable themselves silently when unset." />
              <ul className="divide-y divide-line p-2">
                {data.integrations.map((i) => (
                  <li key={i.key} className="flex items-start gap-3 px-3 py-3.5" data-testid={`integration-${i.key}`}>
                    {i.configured ? <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-4.5 shrink-0 text-muted" />}
                    <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2 text-[14px] font-medium">{i.label}<Badge tone={i.required === "essential" ? "accent" : "neutral"}>{i.required}</Badge></div>
                      <p className="mt-0.5 text-[12.5px] text-muted">{i.affects}</p>
                      {i.note && i.configured && <p className="mt-0.5 text-[12px] text-muted">{i.note}</p>}
                      {!i.configured && <p className="mt-1 font-mono text-[11.5px] text-warning">Missing: {i.missing.join(", ")}</p>}
                      {i.key === "gmail" && i.configured && data.gmailHealth && <p className={`mt-1 text-[12px] ${data.gmailHealth.ok ? "text-success" : "text-danger"}`} data-testid="gmail-health">{data.gmailHealth.ok ? "✓ Authorization verified just now." : data.gmailHealth.message}</p>}</div>
                    <Badge tone={i.configured ? "success" : "neutral"}>{i.configured ? "Configured" : "Not set"}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
            <Card>
              <CardHeader title="Gmail inbox polling" subtitle={data.sender ? `Sending as ${data.sender}. Replies are read from this inbox.` : "Set the four GMAIL_* variables to enable."} />
              <div className="space-y-2 p-5 pt-4 text-[13px] text-muted">
                <p>The scheduler endpoint checks the inbox, applies replies, then runs due reminders and closures. Call it every minute with <code className="font-mono text-[12px]">Authorization: Bearer $CRON_SECRET</code>:</p>
                <div className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded-lg bg-surface-2 px-3 py-2 font-mono text-[12.5px]">{data.tickUrl}</code><Button size="sm" onClick={() => { void navigator.clipboard?.writeText(data.tickUrl); toast("info", "URL copied."); }}><Copy className="size-3.5" /> Copy</Button></div>
              </div>
            </Card>
          </div>
          <div className="min-w-0 space-y-5 lg:col-span-2">
            <Card>
              <CardHeader title="Feature availability" subtitle={data.liveReady ? "Everything required for LIVE mode is configured." : "LIVE mode is off until the essentials are set. Simulation works fully today."} />
              <ul className="space-y-2.5 p-5 pt-4">{FEATURES.map(([k, label, help]) => <li key={k} className="flex items-start gap-2.5"><span className={`mt-1.5 size-2 shrink-0 rounded-full ${data.features[k] ? "bg-success" : "bg-white/20"}`} /><div><div className="text-[13.5px] font-medium">{label} <span className="text-[12px] font-normal text-muted">{data.features[k] ? "· available" : "· unavailable"}</span></div><div className="text-[12.5px] text-muted">{help}</div></div></li>)}</ul>
            </Card>
            <Card className="p-5"><div className="flex items-center gap-2 text-[14px] font-medium"><Database className="size-4 text-accent-2" /> Storage: {data.store === "supabase" ? "Supabase PostgreSQL" : "Local demo store"}</div><p className="mt-1 text-[12.5px] text-muted">AI model: <span className="font-mono">{data.geminiModel}</span> (change with GEMINI_MODEL).</p></Card>
            <Card className="p-5"><div className="flex items-center gap-2 text-[14px] font-medium"><FlaskConical className="size-4 text-accent-2" /> Demo data</div><p className="mt-1 text-[12.5px] text-muted">Removes sample/simulated demo events only. Real events are never deleted.</p><Button className="mt-3" onClick={reset} loading={busy}><RotateCcw className="size-4" /> Reset demo data</Button></Card>
          </div>
        </div>
      )}
    </>
  );
}
