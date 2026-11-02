-- Connexion par code PIN (usage personnel) à la place du lien magique par e-mail.
-- Le code est stocké haché (bcrypt) dans private.app_config ('login_pin_hash'), vérifié en base ;
-- 5 erreurs en 15 minutes ou 10 en 24 heures bloquent la connexion, avec une alerte poussée.
-- Code bon : le serveur ouvre la session du propriétaire sans e-mail (lien magique généré et vérifié
-- côté serveur, apps/web/src/app/login/actions.ts).

create table private.login_attempts (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  ok boolean not null
);

create index on private.login_attempts (created_at desc);

create or replace function public.pin_login(p_pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_recent int;
  v_day int;
begin
  select count(*) filter (where created_at > now() - interval '15 minutes'), count(*)
    into v_recent, v_day
  from private.login_attempts
  where not ok and created_at > now() - interval '24 hours';
  if v_recent >= 5 or v_day >= 10 then
    return 'locked';
  end if;

  select value into v_hash from private.app_config where key = 'login_pin_hash';
  if v_hash is null then
    return 'disabled';
  end if;

  if extensions.crypt(p_pin, v_hash) = v_hash then
    -- Un code bon remet les compteurs à zéro.
    delete from private.login_attempts where not ok;
    insert into private.login_attempts (ok) values (true);
    return 'ok';
  end if;

  insert into private.login_attempts (ok) values (false);
  -- Seuil atteint par cet essai : alerte poussée (Telegram) pour Grégoire.
  if v_recent + 1 = 5 or v_day + 1 = 10 then
    insert into public.notifications (agent_slug, level, push, title, body, link)
    values (
      null, 'important', true, 'Connexion bloquée : code faux',
      case when v_day + 1 = 10
        then '10 essais faux en 24 heures : connexion bloquée jusqu''à demain.'
        else '5 essais faux en 15 minutes : connexion bloquée 15 minutes.'
      end,
      '/settings'
    );
  end if;
  return 'invalid';
end;
$$;

-- Adresse du compte propriétaire (pour ouvrir sa session sans dépendre d'OWNER_EMAIL).
create or replace function public.owner_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email::text from private.owner o join auth.users u on u.id = o.user_id;
$$;

revoke execute on function public.pin_login(text) from public, anon, authenticated;
revoke execute on function public.owner_email() from public, anon, authenticated;
grant execute on function public.pin_login(text) to service_role;
grant execute on function public.owner_email() to service_role;
