-- Table jetable pour l'étape 1. À exécuter dans le SQL Editor du projet Supabase hapaxio.
-- Supprimée à l'étape 2, remplacée par les vraies migrations.

create table if not exists public.feasibility_checks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check_name text not null,          -- '1a', '1b' ou '1c'
  detail text
);

alter table public.feasibility_checks enable row level security;

drop policy if exists "owner only" on public.feasibility_checks;
create policy "owner only" on public.feasibility_checks
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Vérification après chaque test :
-- select check_name, detail, owner_id, created_at from public.feasibility_checks order by created_at desc;
