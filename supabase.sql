-- Raoued-ClimRisk history (Supabase / Postgres).
-- Run this in the Supabase SQL editor, then paste the project URL
-- and the anon key into config.js (SUPABASE_URL, SUPABASE_ANON_KEY).
-- Enable Email/password sign-in in Authentication -> Providers.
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
  created_at timestamptz not null default now()
);

alter table public.historique_alertes enable row level security;

drop policy if exists "public read historique" on public.historique_alertes;
create policy "public read historique"
  on public.historique_alertes
  for select
  to anon, authenticated
  using (true);

drop policy if exists "municipal insert historique" on public.historique_alertes;
create policy "municipal insert historique"
  on public.historique_alertes
  for insert
  to authenticated
  with check (true);

-- No update/delete policies: rows stay as an archive.
-- Do not put a service-role key in the browser config.
