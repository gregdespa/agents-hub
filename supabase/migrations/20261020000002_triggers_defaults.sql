-- Déclencheurs, valeurs par défaut et Realtime.

-- ---------------------------------------------------------------------------
-- Valeurs par défaut du propriétaire : registre des agents et réglages vides.
-- Les agents lisent ces réglages ; rien n'est inventé (valeurs vides à compléter dans /settings).
-- ---------------------------------------------------------------------------

create or replace function private.bootstrap_owner(p_owner uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.agents (owner_id, slug, name, role, schedule_cron, schedule_label) values
    (p_owner, 'jarvis', 'Jarvis', 'Secrétaire et chef d''orchestre : briefing, plan du jour, urgences', array['30 7 * * *', '30 21 * * *'], '07:30 et 21:30'),
    (p_owner, 'veille', 'Veille tech et IA', 'Cinq actualités IA et tech par jour', array['0 7 * * *'], '07:00, digest le dimanche'),
    (p_owner, 'leads', 'Leads', 'Prospects ShakeUp et hapaxio, brouillons de mails', array['0 8 * * 1'], 'Lundi 08:00'),
    (p_owner, 'stage', 'Stage', 'Offres de stage IA 2027 et candidatures', array['0 8 * * *'], '08:00, point le vendredi'),
    (p_owner, 'social', 'Réseaux sociaux', 'Brouillons de posts de la semaine', array['0 18 * * 0'], 'Dimanche 18:00'),
    (p_owner, 'nutrition', 'Nutrition', 'Analyse des photos de repas', array['0 17 * * 0'], 'À chaque photo, bilan le dimanche 17:00'),
    (p_owner, 'sport', 'Coach sportif', 'Plan d''entraînement et bilan', array['0 19 * * 0'], 'Après chaque séance, plan le dimanche 19:00'),
    (p_owner, 'livres', 'Livres', 'Fiches de lecture et révision espacée', array['30 6 * * *'], '06:30, et à chaque livre ajouté')
  on conflict (owner_id, slug) do nothing;

  insert into public.settings (owner_id, key, value) values
    (p_owner, 'timezone', '"Europe/Paris"'),
    (p_owner, 'sender_identity', '{"name": "Grégoire Desparain", "email": "", "signature": ""}'),
    (p_owner, 'vip_list', '[]'),
    (p_owner, 'social_platforms', '["linkedin"]'),
    (p_owner, 'post_languages', '{"shakeup": "fr", "hapaxio": "fr", "perso": "en"}'),
    (p_owner, 'target_zones', '{"shakeup": [], "hapaxio": ["Hauts-de-France"]}'),
    (p_owner, 'cv_markdown', '""'),
    (p_owner, 'stage_criteria', '{"duration_months": 4, "year": 2027, "start_date": null, "countries": ["US", "FR"], "notes": ""}'),
    (p_owner, 'news_sources', '["https://news.ycombinator.com", "https://arxiv.org/list/cs.AI/recent", "https://www.anthropic.com/news", "https://openai.com/news", "https://blog.google/technology/ai/"]'),
    (p_owner, 'notification_rules', '{"urgent_max_per_day": 3, "vip_reply_is_urgent": true, "event_unprepared_hours": 2, "deadline_hours": 24}')
  on conflict (owner_id, key) do nothing;
end;
$$;

-- Le premier compte créé devient le propriétaire (inscriptions désactivées ensuite).
create or replace function private.claim_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.owner) then
    insert into private.owner (user_id) values (new.id);
    perform private.bootstrap_owner(new.id);
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created_claim_owner
  after insert on auth.users
  for each row execute function private.claim_owner();

-- Si un compte existait déjà avant la migration, le plus ancien devient propriétaire.
do $$
declare
  first_user uuid;
begin
  if not exists (select 1 from private.owner) then
    select id into first_user from auth.users order by created_at limit 1;
    if first_user is not null then
      insert into private.owner (user_id) values (first_user);
      perform private.bootstrap_owner(first_user);
    end if;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Règles métier en base
-- ---------------------------------------------------------------------------

-- Urgences plafonnées (settings.notification_rules.urgent_max_per_day, 3 par défaut) :
-- au-delà, la notification est rétrogradée en « important » pour être reprise dans le briefing.
create or replace function private.cap_urgent_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_per_day int;
  today_count int;
begin
  if new.level <> 'urgent' then
    return new;
  end if;

  select coalesce((value ->> 'urgent_max_per_day')::int, 3) into max_per_day
  from public.settings
  where owner_id = new.owner_id and key = 'notification_rules';
  max_per_day := coalesce(max_per_day, 3);

  select count(*) into today_count
  from public.notifications
  where owner_id = new.owner_id
    and level = 'urgent'
    and (created_at at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date;

  if today_count >= max_per_day then
    new.level := 'important';
  end if;
  return new;
end;
$$;

create trigger notifications_cap_urgent
  before insert on public.notifications
  for each row execute function private.cap_urgent_notifications();

-- Dernière exécution visible dans le registre des agents.
create or replace function private.touch_agent_last_run()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.agents
  set last_run_at = greatest(coalesce(last_run_at, '-infinity'), coalesce(new.finished_at, new.started_at))
  where owner_id = new.owner_id and slug = new.agent_slug;
  return new;
end;
$$;

create trigger agent_runs_touch_agent
  after insert on public.agent_runs
  for each row execute function private.touch_agent_last_run();

create or replace function private.tasks_done_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then
    new.done_at := coalesce(new.done_at, now());
  elsif new.status <> 'done' then
    new.done_at := null;
  end if;
  return new;
end;
$$;

create trigger tasks_set_done_at
  before insert or update of status on public.tasks
  for each row execute function private.tasks_done_at();

create or replace function private.leads_status_changed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end;
$$;

create trigger leads_touch_status
  before update of status on public.leads
  for each row execute function private.leads_status_changed();

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger settings_touch_updated_at
  before update on public.settings
  for each row execute function private.touch_updated_at();

-- Les fonctions déclencheurs sont appelées par OID : aucun accès au schéma private n'est nécessaire.
revoke execute on all functions in schema private from public, anon, authenticated;

-- Rétention (spec, Prospection) : leads perdus supprimés après 12 mois.
-- Appelée par la route cron quotidienne du serveur.
create or replace function public.purge_lost_leads()
returns integer
language sql
security definer
set search_path = ''
as $$
  with deleted as (
    delete from public.leads
    where status = 'lost' and status_changed_at < now() - interval '12 months'
    returning 1
  )
  select count(*)::int from deleted;
$$;

revoke execute on function public.purge_lost_leads() from public, anon, authenticated;
grant execute on function public.purge_lost_leads() to service_role;

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table
  public.notifications,
  public.approvals,
  public.briefings,
  public.agent_runs,
  public.tasks,
  public.meals,
  public.fire_requests;
