-- Agents sur l'API Claude (clé API, facturation à l'usage) au lieu des routines Claude Code.
-- Le serveur exécute la boucle de chaque agent (apps/web/src/lib/agents) ; l'agent lit et écrit la base
-- par un outil SQL connecté avec le rôle restreint hapaxio_agent défini ici.

-- ---------------------------------------------------------------------------
-- Modèle par agent (Haiku par défaut), choisi dans /agents
-- ---------------------------------------------------------------------------

alter table public.agents add column model text not null default 'claude-haiku-5-5'
  check (model in ('claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-1'));
alter table public.agents drop column routine_ref;

-- ---------------------------------------------------------------------------
-- File des exécutions : une ligne = une exécution, avec sa consommation
-- pending (en attente ou à rejouer) -> sent (en cours) -> done | failed
-- ---------------------------------------------------------------------------

alter table public.fire_requests drop constraint fire_requests_status_check;
update public.fire_requests set status = 'done' where status = 'sent';
alter table public.fire_requests add constraint fire_requests_status_check
  check (status in ('pending', 'sent', 'done', 'failed'));
alter table public.fire_requests drop column session_url;

alter table public.fire_requests
  add column kind text not null default 'manual' check (kind in ('manual', 'scheduled')),
  -- Créneau horaire d'une exécution planifiée : un même créneau ne part qu'une fois.
  add column scheduled_for timestamptz,
  add column model text,
  add column finished_at timestamptz,
  add column turns smallint,
  add column input_tokens integer,
  add column output_tokens integer,
  add column cache_read_tokens integer,
  add column cache_write_tokens integer,
  add column web_searches integer,
  -- Estimation à partir des tarifs publics (lib/agents/pricing.ts), en dollars.
  add column cost_usd numeric(10, 5),
  -- Réponse finale de l'agent (trois lignes au plus).
  add column result_text text;

create unique index fire_requests_scheduled_slot on public.fire_requests (owner_id, agent_slug, scheduled_for)
  where scheduled_for is not null;
create index on public.fire_requests (created_at desc);

-- ---------------------------------------------------------------------------
-- Budget mensuel de l'API (réglage lu par le serveur avant chaque exécution)
-- ---------------------------------------------------------------------------

insert into public.settings (owner_id, key, value)
select user_id, 'llm_budget', '{"monthly_usd": 20}'::jsonb from private.owner
on conflict (owner_id, key) do nothing;

create or replace function private.bootstrap_llm_budget()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.settings (owner_id, key, value) values (new.user_id, 'llm_budget', '{"monthly_usd": 20}')
  on conflict (owner_id, key) do nothing;
  return new;
end;
$$;

create trigger owner_bootstrap_llm_budget
  after insert on private.owner
  for each row execute function private.bootstrap_llm_budget();

-- ---------------------------------------------------------------------------
-- Rôle SQL des agents
-- ---------------------------------------------------------------------------
-- Connexion directe (AGENT_DATABASE_URL) : le rôle est créé sans mot de passe ; le propriétaire l'active
-- une fois dans le SQL Editor :  alter role hapaxio_agent with login password '<mot de passe fort>';
-- Les droits reprennent ceux de l'ancien endpoint d'ingestion : lecture large, écriture sur une liste blanche,
-- aucune suppression, jamais les colonnes de décision de Grégoire (validation, publication auto, corrections).

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'hapaxio_agent') then
    create role hapaxio_agent nologin noinherit;
  end if;
end
$$;

alter role hapaxio_agent set statement_timeout = '20s';
alter role hapaxio_agent set idle_in_transaction_session_timeout = '30s';
alter role hapaxio_agent connection limit 10;

grant usage on schema public to hapaxio_agent;
grant execute on function public.owner_id() to hapaxio_agent;

do $$
declare
  read_tables text[] := array[
    'settings', 'goals', 'agents', 'agent_runs', 'briefings', 'tasks', 'approvals', 'notifications',
    'leads', 'job_offers', 'social_posts', 'meals', 'workouts', 'body_metrics', 'books', 'book_notes', 'news_items'
  ];
  insert_tables text[] := array[
    'agent_runs', 'briefings', 'tasks', 'approvals', 'notifications', 'leads', 'job_offers',
    'social_posts', 'workouts', 'book_notes', 'news_items'
  ];
  update_tables text[] := insert_tables || array['meals'];
  always_forbidden text[] := array['id', 'owner_id', 'created_at'];
  t text;
  cols text;
  forbidden text[];
begin
  foreach t in array read_tables loop
    execute format('grant select on public.%I to hapaxio_agent', t);
    execute format('create policy agent_read on public.%I for select to hapaxio_agent using (true)', t);
  end loop;

  foreach t in array insert_tables loop
    forbidden := always_forbidden || case t
      when 'approvals' then array['decided_at', 'decision_note']
      when 'social_posts' then array['published_url', 'auto_publish']
      else array[]::text[]
    end;
    select string_agg(quote_ident(column_name), ', ') into cols
    from information_schema.columns
    where table_schema = 'public' and table_name = t and column_name <> all (forbidden);
    execute format('grant insert (%s) on public.%I to hapaxio_agent', cols, t);
  end loop;

  foreach t in array update_tables loop
    forbidden := always_forbidden || case t
      when 'approvals' then array['status', 'decided_at', 'decision_note', 'kind', 'ref_table', 'ref_id']
      when 'social_posts' then array['auto_publish']
      when 'meals' then array['user_correction', 'photo_url', 'photo_public_id', 'eaten_at', 'source']
      else array[]::text[]
    end;
    select string_agg(quote_ident(column_name), ', ') into cols
    from information_schema.columns
    where table_schema = 'public' and table_name = t and column_name <> all (forbidden);
    execute format('grant update (%s) on public.%I to hapaxio_agent', cols, t);
  end loop;

  -- Statut initial imposé, édition limitée à ce que Grégoire n'a pas encore validé.
  foreach t in array insert_tables loop
    if t = 'approvals' then
      create policy agent_insert on public.approvals for insert to hapaxio_agent with check (status = 'pending');
    elsif t = 'social_posts' then
      create policy agent_insert on public.social_posts for insert to hapaxio_agent
        with check (status = 'draft' and not auto_publish);
    else
      execute format('create policy agent_insert on public.%I for insert to hapaxio_agent with check (true)', t);
    end if;
  end loop;

  foreach t in array update_tables loop
    if t = 'approvals' then
      create policy agent_update on public.approvals for update to hapaxio_agent
        using (status = 'pending') with check (status = 'pending');
    elsif t = 'social_posts' then
      -- Un brouillon reste un brouillon ; seul un post approuvé avec auto_publish (coché par Grégoire)
      -- peut être réservé (published_url = 'pending:…') puis passer en « published » (publication LinkedIn
      -- opt-in de l'agent social).
      create policy agent_update on public.social_posts for update to hapaxio_agent
        using (status = 'draft' or (status = 'approved' and auto_publish))
        with check ((status = 'draft' and not auto_publish) or (status in ('approved', 'published') and auto_publish));
    else
      execute format('create policy agent_update on public.%I for update to hapaxio_agent using (true) with check (true)', t);
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Planification : pg_cron appelle /api/cron/tick toutes les 5 minutes
-- (le cron Vercel du plan Hobby ne passe qu'une fois par jour).
-- URL et secret dans private.app_config, renseignés depuis /agents par public.configure_tick().
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron;

create or replace function public.configure_tick(p_url text, p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_owner() then
    raise exception 'Réservé au propriétaire' using errcode = '42501';
  end if;
  insert into private.app_config (key, value) values ('tick_url', p_url), ('tick_secret', p_secret)
  on conflict (key) do update set value = excluded.value, updated_at = now();
end;
$$;

revoke execute on function public.configure_tick(text, text) from public, anon;
grant execute on function public.configure_tick(text, text) to authenticated;

create or replace function public.tick_configured()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_owner()
     and exists (select 1 from private.app_config where key = 'tick_url')
     and exists (select 1 from private.app_config where key = 'tick_secret');
$$;

revoke execute on function public.tick_configured() from public, anon;
grant execute on function public.tick_configured() to authenticated;

create or replace function private.cron_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select value into v_url from private.app_config where key = 'tick_url';
  select value into v_secret from private.app_config where key = 'tick_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  perform net.http_get(
    url := v_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 60000
  );
end;
$$;

revoke execute on all functions in schema private from public, anon, authenticated;

select cron.schedule('hapaxio-tick', '*/5 * * * *', 'select private.cron_tick()');
