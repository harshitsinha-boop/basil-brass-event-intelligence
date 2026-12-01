"use client";
import { Play, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EventCard, type EventSummary } from "@/components/event-widgets";
import { PageHeader } from "@/components/shell";
import { Button, EmptyState, ErrorNote, LinkButton, Skeleton, useToast } from "@/components/ui";
import { post, useApi } from "@/lib/client/api";

export default function EventsPage() {
  const { data, loading, error, reload } = useApi<{ events: EventSummary[] }>("/api/events", { refreshMs: 5000 });
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();
  async function demo(stage: "full" | "interactive") {
    setBusy(stage);
    const r = await post<{ event: { config: { eventId: string } } }>("/api/demo", { stage });
    setBusy(null);
    if (!r.ok) return toast("error", r.error.message);
    router.push(`/events/${r.data.event.config.eventId}`);
  }
  const events = data?.events ?? [];
  return (
    <>
      <PageHeader title="Events" description="Every event has its own operations dashboard: guests, replies, seats and the final report."
        actions={<><Button onClick={() => demo("interactive")} loading={busy === "interactive"}><Play className="size-4" /> Interactive demo</Button><LinkButton href="/events/new" variant="primary"><Plus className="size-4" /> New event</LinkButton></>} />
      {error && <ErrorNote message={error.message} onRetry={reload} />}
      {loading ? <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-52" /><Skeleton className="h-52" /></div>
        : events.length === 0 ? <EmptyState title="No events yet" body="Upload a guest roster (Excel) to create an event, or start the interactive demo to explore with sample guests." action={<LinkButton href="/events/new" variant="primary">Create an event</LinkButton>} />
        : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{events.map((e) => <EventCard key={e.eventId} e={e} />)}</div>}
    </>
  );
}
