-- hapaxio : schéma complet (spec, « Modèle de données »).
-- Un seul utilisateur. Les agents écrivent via le connecteur Supabase (sans session) :
-- owner_id prend alors l'identifiant du propriétaire enregistré dans private.owner.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Propriétaire unique
-- ---------------------------------------------------------------------------

create table private.owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  claimed_at timestamptz not null default now()
);

-- Identifiant du propriétaire, même sans session (écritures des agents).
create or replace function public.owner_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.uid(), (select user_id from private.owner limit 1));
$$;

-- Vrai seulement pour le compte propriétaire connecté.
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.owner where user_id = auth.uid());
$$;

revoke execute on function public.owner_id() from public, anon;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.owner_id() to authenticated, service_role;
grant execute on function public.is_owner() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.settings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  key text not null,
  value jsonb not null default 'null'::jsonb,
  unique (owner_id, key)
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  domain text not null check (domain in ('nutrition', 'sport', 'stage', 'business')),
  title text not null,
  target jsonb not null default '{}'::jsonb,
  active boolean not null default true
);

create table public.agents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  slug text not null,
  name text not null,
  role text not null,
  enabled boolean not null default true,
  schedule_cron text[] not null default '{}',
  schedule_label text,
  routine_ref text,
  last_run_at timestamptz,
  unique (owner_id, slug)
);

create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  agent_slug text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('ok', 'error')),
  summary text,
  error text
);

create table public.briefings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  date date not null default (now() at time zone 'Europe/Paris')::date,
  kind text not null check (kind in ('morning', 'evening', 'weekly')),
  -- Section du bilan hebdomadaire (sport, nutrition, cabinet…) ; null pour matin et soir.
  section text,
  content_md text not null,
  -- Plan structuré : {"priorities": ["…"], "blocks": [{"start":"09:00","end":"10:30","title":"…"}],
  --                   "review_questions": [{"book_id":"…","question":"…"}]}
  plan jsonb not null default '{}'::jsonb
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  title text not null,
  notes text,
  due_at timestamptz,
  status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  project text check (project in ('shakeup', 'hapaxio', 'perso', 'ecole')),
  -- 1 = haute, 2 = normale, 3 = si le temps le permet
  priority smallint not null default 2 check (priority between 1 and 3),
  source text not null default 'user',
  done_at timestamptz
);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  agent_slug text not null,
  kind text not null check (kind in ('email_draft', 'post', 'application', 'calendar_block', 'other')),
  title text not null,
  -- email_draft : {to, subject, body} ; post : {platform, text} ; application : {cover_letter, cv_highlights, outreach_message}
  -- calendar_block : {start, end, title} ; other : libre
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'edited', 'rejected')),
  decided_at timestamptz,
  decision_note text,
  -- Lien vers la ligne concernée (leads, job_offers, social_posts…)
  ref_table text,
  ref_id uuid
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  agent_slug text,
  level text not null default 'info' check (level in ('info', 'important', 'urgent')),
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  pushed_at timestamptz
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  project text not null check (project in ('shakeup', 'hapaxio')),
  company text not null,
  contact_name text,
  contact_email text,
  role text,
  city text,
  source_url text,
  fit_score smallint check (fit_score between 0 and 100),
  fit_reason text,
  status text not null default 'new' check (status in ('new', 'contacted', 'replied', 'meeting', 'won', 'lost')),
  status_changed_at timestamptz not null default now(),
  next_action_at timestamptz,
  notes text
);

create table public.job_offers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  company text not null,
  title text not null,
  location text,
  country text,
  url text not null unique,
  posted_at date,
  fit_score smallint check (fit_score between 0 and 100),
  fit_reason text,
  -- [{"flag":"us_work_authorization","detail":"…","blocking":true}]
  requirements_flags jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (status in ('new', 'applying', 'applied', 'interview', 'offer', 'rejected')),
  notes text
);

create table public.social_posts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  platform text not null,
  project text not null check (project in ('shakeup', 'hapaxio', 'perso')),
  language text not null default 'fr' check (language in ('fr', 'en')),
  draft_md text not null,
  media_url text,
  scheduled_for timestamptz,
  status text not null default 'draft' check (status in ('draft', 'approved', 'published')),
  published_url text,
  source_facts text
);

create table public.meals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  eaten_at timestamptz not null default now(),
  -- URL Cloudinary signée (livraison authentifiée), lisible par l'agent nutrition
  photo_url text,
  photo_public_id text,
  description text,
  kcal integer,
  kcal_low integer,
  kcal_high integer,
  protein_g numeric(6, 1),
  carbs_g numeric(6, 1),
  fat_g numeric(6, 1),
  confidence numeric(3, 2) check (confidence between 0 and 1),
  status text not null default 'pending_analysis' check (status in ('pending_analysis', 'analyzed')),
  -- {description?, kcal?, protein_g?, carbs_g?, fat_g?} : l'emporte toujours sur l'estimation
  user_correction jsonb
);

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  date date not null,
  status text not null default 'planned' check (status in ('planned', 'done')),
  type text not null,
  -- [{"name":"Squat","sets":[{"reps":8,"load_kg":60}]}]
  exercises jsonb not null default '[]'::jsonb,
  duration_min integer,
  rpe smallint check (rpe between 1 and 10),
  notes text,
  coach_comment text
);

create table public.body_metrics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  date date not null default (now() at time zone 'Europe/Paris')::date,
  weight_kg numeric(5, 2),
  measures jsonb not null default '{}'::jsonb,
  notes text
);

create table public.books (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  title text not null,
  author text,
  status text not null default 'to_read' check (status in ('to_read', 'reading', 'done')),
  source_file_url text,
  user_notes text
);

create table public.book_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  book_id uuid not null unique references public.books (id) on delete cascade,
  summary_md text not null,
  key_ideas jsonb not null default '[]'::jsonb,
  practices jsonb not null default '[]'::jsonb,
  -- [{"id":"q1","question":"…","answer":"…","next_review_at":"2026-10-21","box":0}] ; box 0..3 = intervalles 1, 3, 7, 21 jours
  quiz jsonb not null default '[]'::jsonb,
  basis text not null check (basis in ('provided_text', 'general_knowledge'))
);

create table public.news_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  date date not null default (now() at time zone 'Europe/Paris')::date,
  title text not null,
  url text not null unique,
  source text,
  published_at date,
  summary text,
  tags text[] not null default '{}',
  relevance smallint check (relevance between 1 and 5),
  is_rumor boolean not null default false,
  read_at timestamptz,
  saved boolean not null default false
);

-- File des déclenchements de routines (réessai si l'API refuse : limite, erreur).
create table public.fire_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.owner_id() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  agent_slug text not null,
  text text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  session_url text,
  last_error text
);

-- ---------------------------------------------------------------------------
-- Index
-- ---------------------------------------------------------------------------

create index on public.agent_runs (agent_slug, started_at desc);
create index on public.briefings (date desc, kind);
create index on public.tasks (status, due_at);
create index on public.approvals (status, created_at desc);
create index on public.notifications (read_at, created_at desc);
create index on public.notifications (level, created_at desc);
create index on public.leads (project, status);
create index on public.leads (next_action_at);
create index on public.job_offers (status, fit_score desc);
create index on public.social_posts (status, scheduled_for);
create index on public.meals (eaten_at desc);
create index on public.meals (status);
create index on public.workouts (date desc, status);
create index on public.body_metrics (date desc);
create index on public.books (status);
create index on public.news_items (date desc, relevance desc);
create index on public.fire_requests (status, next_attempt_at);

-- ---------------------------------------------------------------------------
-- RLS : propriétaire uniquement, sur chaque table
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'settings', 'goals', 'agents', 'agent_runs', 'briefings', 'tasks', 'approvals',
    'notifications', 'leads', 'job_offers', 'social_posts', 'meals', 'workouts',
    'body_metrics', 'books', 'book_notes', 'news_items', 'fire_requests'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format(
      'create policy owner_only on public.%I for all to authenticated '
      'using ((select public.is_owner()) and owner_id = (select auth.uid())) '
      'with check ((select public.is_owner()) and owner_id = (select auth.uid()))',
      t
    );
  end loop;
end
$$;
