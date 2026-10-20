-- Notifications Telegram : la base appelle le serveur (POST /api/push) quand il faut prévenir Grégoire.
-- Envoi par pg_net (asynchrone, ne bloque jamais l'écriture) ; URL et secret dans private.app_config,
-- renseignés depuis /settings par public.configure_push().

create extension if not exists pg_net with schema extensions;

-- Réponse de Jarvis à une demande reçue sur Telegram : poussée même si elle n'est pas urgente.
alter table public.notifications add column push boolean not null default false;

-- Origine du repas : le résultat de l'analyse n'est renvoyé sur Telegram que pour les photos envoyées par Telegram.
alter table public.meals add column source text not null default 'web' check (source in ('web', 'telegram'));

-- Publication LinkedIn (spec, Réseaux sociaux : « après validation de l'utilisateur, post par post ») :
-- seul un post approved avec auto_publish = true, coché par Grégoire, peut être publié par l'agent social.
alter table public.social_posts add column auto_publish boolean not null default false;

-- Cohérence : auto_publish n'a de sens que sur un post approuvé ou déjà publié.
alter table public.social_posts add constraint social_posts_auto_publish_approved
  check (not auto_publish or status in ('approved', 'published'));

create table private.app_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create or replace function public.configure_push(p_url text, p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_owner() then
    raise exception 'Réservé au propriétaire' using errcode = '42501';
  end if;
  insert into private.app_config (key, value) values ('push_url', p_url), ('push_secret', p_secret)
  on conflict (key) do update set value = excluded.value, updated_at = now();
end;
$$;

revoke execute on function public.configure_push(text, text) from public, anon;
grant execute on function public.configure_push(text, text) to authenticated;

-- Vrai si l'envoi est configuré (pour l'affichage dans /settings, sans révéler le secret).
create or replace function public.push_configured()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_owner()
     and exists (select 1 from private.app_config where key = 'push_url')
     and exists (select 1 from private.app_config where key = 'push_secret');
$$;

revoke execute on function public.push_configured() from public, anon;
grant execute on function public.push_configured() to authenticated;

create or replace function private.push_event(p_type text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select value into v_url from private.app_config where key = 'push_url';
  select value into v_secret from private.app_config where key = 'push_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('type', p_type, 'id', p_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 5000
  );
exception when others then
  -- Une notification non poussée ne doit jamais faire échouer l'écriture de l'agent.
  raise warning 'push_event % % : %', p_type, p_id, sqlerrm;
end;
$$;

create or replace function private.push_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Après le plafond des urgences (déclencheur BEFORE) : une urgence rétrogradée n'est pas poussée.
  if new.level = 'urgent' or new.push then
    perform private.push_event('notification', new.id);
  end if;
  return new;
end;
$$;

create trigger notifications_push
  after insert on public.notifications
  for each row execute function private.push_notification();

create or replace function private.push_briefing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind in ('morning', 'evening') then
    perform private.push_event('briefing', new.id);
  end if;
  return new;
end;
$$;

create trigger briefings_push
  after insert on public.briefings
  for each row execute function private.push_briefing();

create or replace function private.push_meal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.source = 'telegram' and old.status = 'pending_analysis' and new.status = 'analyzed' then
    perform private.push_event('meal', new.id);
  end if;
  return new;
end;
$$;

create trigger meals_push
  after update of status on public.meals
  for each row execute function private.push_meal();

revoke execute on all functions in schema private from public, anon, authenticated;
