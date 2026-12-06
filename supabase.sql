-- Raoued-ClimRisk history (Supabase / Postgres).
-- Run this in the Supabase SQL editor, then paste the project URL
-- and the anon key into config.js (SUPABASE_URL, SUPABASE_ANON_KEY).
-- Enable Email/password sign-in and Confirm email in Authentication -> Providers.
-- Dashboard personas are stored in auth user_metadata as dashboard_role.
-- They are self-selected display preferences, not authorization roles.

create table if not exists public.historique_alertes (
  id uuid primary key default gen_random_uuid(),
  date_declenchement date not null,
  type_risque text not null,
  zone text not null,
  niveau_alerte text not null,
  pluie_mm numeric,
  temperature_c numeric,
  pic text,
  interventions_effectuees text,
  source_label text,
  source_url text,
  created_at timestamptz not null default now()
);

alter table public.historique_alertes
  add column if not exists source_label text,
  add column if not exists source_url text;

alter table public.historique_alertes enable row level security;

drop policy if exists "public read historique" on public.historique_alertes;
create policy "public read historique"
  on public.historique_alertes
  for select
  to anon, authenticated
  using (true);

drop policy if exists "municipal insert historique" on public.historique_alertes;

-- No client insert/update/delete policies: submissions stay local until a
-- verified moderation workflow is implemented.
-- Do not put a service-role key in the browser config.

create table if not exists public.device_push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  dashboard_role text not null default 'CITOYEN',
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

alter table public.device_push_subscriptions enable row level security;
revoke all on public.device_push_subscriptions from anon, authenticated;
grant all on public.device_push_subscriptions to service_role;

-- Push subscription records are written/read only by server functions using
-- the Supabase service-role key.

-- Last automatic weather alert, so api/monitor.js only notifies on changes.
create table if not exists public.alert_state (
  id text primary key,
  signature text not null,
  level text,
  hazard text,
  zone text,
  rain numeric,
  temp numeric,
  updated_at timestamptz not null default now()
);
alter table public.alert_state enable row level security;
revoke all on public.alert_state from anon, authenticated;
grant all on public.alert_state to service_role;

-- The 30-minute schedule (pg_cron + pg_net) calls /api/monitor with the CRON_SECRET.
-- It is created separately so the secret is never stored in this file:
--   select cron.schedule('climatrix-monitor', '*/30 * * * *',
--     $$ select net.http_post(url := 'https://<site>/api/monitor',
--          headers := jsonb_build_object('Content-Type','application/json','x-cron-secret','<CRON_SECRET>'),
--          body := '{}'::jsonb, timeout_milliseconds := 30000) $$);

-- Moderated history: reports submitted through /api/history-report wait here until an admin
-- (SIMULATION_ADMIN_EMAILS) approves them; approved reports are copied into historique_alertes.
create table if not exists public.historique_propositions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  user_email text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  date_declenchement date not null,
  type_risque text not null,
  zone text not null,
  niveau_alerte text not null,
  pic text,
  interventions_effectuees text,
  source_label text not null,
  source_url text not null,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.historique_propositions enable row level security;
revoke all on public.historique_propositions from anon, authenticated;
grant all on public.historique_propositions to service_role;
