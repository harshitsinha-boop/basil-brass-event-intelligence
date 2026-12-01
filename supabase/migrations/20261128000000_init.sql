-- Basil & Brass — initial schema. Run with `supabase db push` or paste into the SQL editor.
create extension if not exists pgcrypto;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  event_id text not null,
  owner_id uuid references auth.users(id) on delete set null,
  mode text not null check (mode in ('LIVE','SIMULATION')),
  is_sample boolean not null default false,
  status text not null check (status in ('DRAFT','RUNNING','CLOSED')),
  event_name text not null,
  venue_capacity integer not null check (venue_capacity > 0),
  host_email text not null,
  reminder_gap_minutes integer not null check (reminder_gap_minutes > 0),
  rsvp_window_minutes integer not null check (rsvp_window_minutes > 0),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  closes_at timestamptz,
  closed_at timestamptz,
  sim_clock timestamptz not null default now(),
  report jsonb,
  version integer not null default 0
);
create unique index if not exists events_event_id_uq on public.events (lower(event_id));

create table if not exists public.guests (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  guest_id text not null,
  name text not null,
  email text not null,
  vip boolean not null default false,
  status text not null check (status in ('INVITED','AWAITING_RESPONSE','ATTENDING','DECLINED','CLARIFICATION_REQUIRED','NO_REPLY','WAITLISTED','DO_NOT_CONTACT')),
  plus_ones integer not null default 0 check (plus_ones >= 0),
  confirmed_at timestamptz,
  first_reply_at timestamptz,
  last_reply_at timestamptz,
  invited_at timestamptz,
  reminder_count integer not null default 0 check (reminder_count between 0 and 2),
  clarification_count integer not null default 0 check (clarification_count between 0 and 1),
  resolution_reason text,
  opted_out boolean not null default false,
  waitlist_reason text,
  position integer not null default 0,  -- roster order, so reports list guests as uploaded
  unique (event_uuid, guest_id)
);
create index if not exists guests_event_status_idx on public.guests (event_uuid, status);
create index if not exists guests_event_email_idx on public.guests (event_uuid, lower(email));

create table if not exists public.dietary_requirements (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  guest_id text not null,
  person text not null check (person in ('guest','plus_one')),
  requirement text not null,
  type text not null check (type in ('allergy','preference','restriction','unknown')),
  category text not null
);
create index if not exists dietary_event_idx on public.dietary_requirements (event_uuid, guest_id);

create table if not exists public.outbound_messages (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  kind text not null,
  guest_id text,
  to_email text not null,
  subject text not null,
  body_text text not null,
  body_html text not null,
  status text not null,
  idempotency_key text not null,
  provider_id text,
  error text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  unique (event_uuid, idempotency_key)  -- idempotency: the same email action can never be recorded twice
);
create index if not exists outbound_provider_idx on public.outbound_messages (provider_id);

create table if not exists public.invitations (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  guest_id text not null,
  outbound_message_id uuid references public.outbound_messages(id) on delete set null,
  sent_at timestamptz,
  unique (event_uuid, guest_id)  -- exactly one initial invitation per guest
);

create table if not exists public.inbound_messages (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  external_id text,
  guest_id text,
  from_email text not null,
  subject text not null default '',
  body text not null,          -- original message preserved verbatim
  received_at timestamptz not null,
  processing text not null,
  classification jsonb,
  classifier_source text,
  attempts integer not null default 0,
  note text
);
create unique index if not exists inbound_external_uq on public.inbound_messages (event_uuid, external_id) where external_id is not null; -- duplicate-webhook protection
create index if not exists inbound_event_idx on public.inbound_messages (event_uuid, received_at);

create table if not exists public.rsvp_responses (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  guest_id text not null,
  attendance text not null,
  plus_ones integer not null,
  intent text not null,
  confidence numeric not null,
  reason text,
  source text,
  created_at timestamptz not null
);
create index if not exists rsvp_event_guest_idx on public.rsvp_responses (event_uuid, guest_id);

create table if not exists public.scheduled_jobs (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  kind text not null check (kind in ('REMINDER','CLOSE')),
  round integer not null default 0,
  run_at timestamptz not null,
  status text not null check (status in ('pending','done','skipped')),
  idempotency_key text not null,
  ran_at timestamptz,
  unique (event_uuid, idempotency_key)  -- a job can be scheduled only once
);
create index if not exists jobs_due_idx on public.scheduled_jobs (status, run_at);

create table if not exists public.event_escalations (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  guest_id text not null,
  reason text not null,
  created_at timestamptz not null,
  unique (event_uuid, guest_id)  -- one escalation per unresolved VIP per event
);

create table if not exists public.capacity_allocations (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  guest_id text not null,
  vip boolean not null,
  requested_seats integer not null check (requested_seats > 0),
  allocated_seats integer not null check (allocated_seats >= 0),
  decision text not null check (decision in ('ALLOCATED','WAITLISTED')),
  alloc_order integer not null,
  reason text not null,
  unique (event_uuid, guest_id)
);

create table if not exists public.audit_logs (
  id uuid primary key,
  event_uuid uuid not null references public.events(id) on delete cascade,
  at timestamptz not null,
  type text not null,
  guest_id text,
  message text not null,
  data jsonb
);
create index if not exists audit_event_at_idx on public.audit_logs (event_uuid, at desc);

-- ───────── Transactional aggregate save with optimistic locking ─────────
create or replace function public.bb_save_event(p jsonb, p_expected_version integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  e jsonb := p->'event';
  v_id uuid := (e->>'id')::uuid;
  v_new integer;
begin
  if exists (select 1 from events where id = v_id) then
    update events set
      status = e->>'status', event_name = e->>'event_name', started_at = (e->>'started_at')::timestamptz,
      closes_at = (e->>'closes_at')::timestamptz, closed_at = (e->>'closed_at')::timestamptz,
      sim_clock = (e->>'sim_clock')::timestamptz, report = e->'report', version = version + 1
    where id = v_id and version = p_expected_version
    returning version into v_new;
    if v_new is null then raise exception 'version_conflict'; end if;
  else
    insert into events (id, event_id, mode, is_sample, status, event_name, venue_capacity, host_email, reminder_gap_minutes,
                        rsvp_window_minutes, created_at, started_at, closes_at, closed_at, sim_clock, report, version)
    values (v_id, e->>'event_id', e->>'mode', (e->>'is_sample')::boolean, e->>'status', e->>'event_name', (e->>'venue_capacity')::int,
            e->>'host_email', (e->>'reminder_gap_minutes')::int, (e->>'rsvp_window_minutes')::int, (e->>'created_at')::timestamptz,
            (e->>'started_at')::timestamptz, (e->>'closes_at')::timestamptz, (e->>'closed_at')::timestamptz,
            (e->>'sim_clock')::timestamptz, e->'report', 0)
    returning version into v_new;
  end if;

  insert into guests select * from jsonb_populate_recordset(null::guests, p->'guests')
  on conflict (event_uuid, guest_id) do update set
    name = excluded.name, email = excluded.email, vip = excluded.vip, status = excluded.status, plus_ones = excluded.plus_ones,
    confirmed_at = excluded.confirmed_at, first_reply_at = excluded.first_reply_at, last_reply_at = excluded.last_reply_at,
    invited_at = excluded.invited_at, reminder_count = excluded.reminder_count, clarification_count = excluded.clarification_count,
    resolution_reason = excluded.resolution_reason, opted_out = excluded.opted_out, waitlist_reason = excluded.waitlist_reason, position = excluded.position;

  delete from dietary_requirements where event_uuid = v_id;
  insert into dietary_requirements select * from jsonb_populate_recordset(null::dietary_requirements, p->'dietary');

  insert into outbound_messages select * from jsonb_populate_recordset(null::outbound_messages, p->'outbound')
  on conflict (event_uuid, idempotency_key) do update set status = excluded.status, provider_id = excluded.provider_id, error = excluded.error, attempts = excluded.attempts;

  insert into invitations select * from jsonb_populate_recordset(null::invitations, p->'invitations')
  on conflict (event_uuid, guest_id) do nothing;

  insert into inbound_messages select * from jsonb_populate_recordset(null::inbound_messages, p->'inbound')
  on conflict (id) do update set processing = excluded.processing, classification = excluded.classification,
    classifier_source = excluded.classifier_source, attempts = excluded.attempts, note = excluded.note, guest_id = excluded.guest_id;

  insert into rsvp_responses select * from jsonb_populate_recordset(null::rsvp_responses, p->'responses')
  on conflict (id) do nothing;

  insert into scheduled_jobs select * from jsonb_populate_recordset(null::scheduled_jobs, p->'jobs')
  on conflict (event_uuid, idempotency_key) do update set status = excluded.status, ran_at = excluded.ran_at;

  insert into event_escalations select * from jsonb_populate_recordset(null::event_escalations, p->'escalations')
  on conflict (event_uuid, guest_id) do nothing;

  delete from capacity_allocations where event_uuid = v_id;
  insert into capacity_allocations select * from jsonb_populate_recordset(null::capacity_allocations, p->'allocations');

  insert into audit_logs select * from jsonb_populate_recordset(null::audit_logs, p->'audit')
  on conflict (id) do nothing;

  return v_new;
end;
$$;
revoke all on function public.bb_save_event(jsonb, integer) from public, anon, authenticated;

-- ───────── Row Level Security ─────────
-- The Next.js server uses the service-role key (bypasses RLS) and never exposes it to the browser.
-- With RLS enabled and the policies below, anon/authenticated clients can only read events they own.
alter table public.events enable row level security;
alter table public.guests enable row level security;
alter table public.dietary_requirements enable row level security;
alter table public.outbound_messages enable row level security;
alter table public.invitations enable row level security;
alter table public.inbound_messages enable row level security;
alter table public.rsvp_responses enable row level security;
alter table public.scheduled_jobs enable row level security;
alter table public.event_escalations enable row level security;
alter table public.capacity_allocations enable row level security;
alter table public.audit_logs enable row level security;

create policy events_owner_read on public.events for select to authenticated using (owner_id = auth.uid());
do $$
declare t text;
begin
  foreach t in array array['guests','dietary_requirements','outbound_messages','invitations','inbound_messages','rsvp_responses','scheduled_jobs','event_escalations','capacity_allocations','audit_logs']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (exists (select 1 from public.events ev where ev.id = %I.event_uuid and ev.owner_id = auth.uid()))', t || '_owner_read', t, t);
  end loop;
end $$;
