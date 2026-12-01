-- Optional seed: one sample DRAFT event so the dashboards are not empty. Fully labelled as sample (is_sample = true).
insert into public.events (id, event_id, mode, is_sample, status, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes)
values ('00000000-0000-0000-0000-0000000000a1', 'EV-SEED', 'SIMULATION', true, 'DRAFT', 'Seed Dinner (Sample)', 60, 'host@example.com', 15, 45)
on conflict do nothing;

insert into public.guests (id, event_uuid, guest_id, name, email, vip, status)
values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'G001', 'Neha Joshi', 'neha.joshi@example.com', true, 'INVITED')
on conflict do nothing;
