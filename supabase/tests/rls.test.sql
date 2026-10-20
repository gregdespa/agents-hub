-- Tests RLS et règles de base (pgTAP). Lancer : supabase test db
-- Tout se passe dans une transaction annulée à la fin : la base locale (et le seed) n'est pas modifiée.
--
-- Vérifie : le premier compte devient propriétaire et reçoit les 8 agents et les réglages par défaut ;
-- un second compte inconnu ne lit ni n'écrit aucune table ; anon ne lit rien ; le propriétaire lit et écrit ;
-- une insertion sans session (rôle postgres, comme le connecteur des routines) reçoit owner_id = propriétaire ;
-- les urgences sont plafonnées par jour ; la purge des leads perdus respecte les 12 mois.

begin;

create extension if not exists pgtap with schema extensions;

select plan(109);

-- ---------------------------------------------------------------------------
-- Installation vierge : on oublie le propriétaire éventuel du seed (annulé par le rollback final).
-- ---------------------------------------------------------------------------

delete from private.owner;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
        'proprietaire@test.invalid', '{"provider": "email", "providers": ["email"]}', '{}', now(), now());

-- 1. Premier compte = propriétaire, avec le registre des agents et les réglages par défaut

select is((select user_id from private.owner), 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'Le premier compte créé devient propriétaire');
select is((select count(*)::int from public.agents where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001'), 8, 'Le propriétaire reçoit les 8 agents');
select is(
  array(select slug from public.agents where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001' order by slug),
  array['jarvis', 'leads', 'livres', 'nutrition', 'social', 'sport', 'stage', 'veille'],
  'Les 8 agents attendus sont présents');
select is(
  array(select key from public.settings where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001' order by key),
  array['cv_markdown', 'news_sources', 'notification_rules', 'post_languages', 'sender_identity', 'social_platforms',
        'stage_criteria', 'target_zones', 'timezone', 'vip_list'],
  'Le propriétaire reçoit les réglages par défaut');
select is(
  (select value ->> 'urgent_max_per_day' from public.settings where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001' and key = 'notification_rules'),
  '3', 'Urgences plafonnées à 3 par jour par défaut');

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-000000000002', 'authenticated', 'authenticated',
        'inconnu@test.invalid', '{"provider": "email", "providers": ["email"]}', '{}', now(), now());

select is((select count(*)::int from private.owner), 1, 'Un seul propriétaire');
select is((select user_id from private.owner), 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'Un second compte ne devient pas propriétaire');
select is((select count(*)::int from public.agents where owner_id = 'bbbbbbbb-0000-4000-8000-000000000002'), 0, 'Un second compte ne reçoit pas d''agents');
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'RLS activée sur toutes les tables publiques');
select is(
  (select count(*)::int from pg_tables t
    where t.schemaname = 'public'
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.tablename)),
  0, 'Chaque table publique a une politique');

-- ---------------------------------------------------------------------------
-- 2. Écritures sans session (rôle postgres, comme le connecteur Supabase des routines)
-- ---------------------------------------------------------------------------

select set_config('request.jwt.claims', '', true);

insert into public.goals (id, domain, title, target) values ('c0000000-0000-4000-8000-000000000001', 'sport', 'Objectif test', '{}');
insert into public.agent_runs (id, agent_slug, started_at, finished_at, status, summary) values ('c0000000-0000-4000-8000-000000000002', 'jarvis', now(), now(), 'ok', 'Exécution test');
insert into public.briefings (id, kind, content_md, plan) values ('c0000000-0000-4000-8000-000000000003', 'morning', '## Priorités', '{"priorities": ["Test"]}');
insert into public.tasks (id, title, source) values ('c0000000-0000-4000-8000-000000000004', 'Tâche connecteur', 'jarvis');
insert into public.approvals (id, agent_slug, kind, title, payload) values ('c0000000-0000-4000-8000-000000000005', 'leads', 'email_draft', 'Brouillon test', '{"to": "a@test.invalid", "subject": "s", "body": "b"}');
insert into public.notifications (id, agent_slug, level, title) values ('c0000000-0000-4000-8000-000000000006', 'jarvis', 'info', 'Notification test');
insert into public.leads (id, project, company, fit_score) values ('c0000000-0000-4000-8000-000000000007', 'hapaxio', 'Entreprise test', 60);
insert into public.job_offers (id, company, title, url) values ('c0000000-0000-4000-8000-000000000008', 'Startup test', 'Stage test', 'https://test.invalid/offre');
insert into public.social_posts (id, platform, project, draft_md) values ('c0000000-0000-4000-8000-000000000009', 'linkedin', 'perso', 'Post test');
insert into public.meals (id, status) values ('c0000000-0000-4000-8000-000000000010', 'pending_analysis');
insert into public.workouts (id, date, type) values ('c0000000-0000-4000-8000-000000000011', current_date, 'Haut du corps');
insert into public.body_metrics (id, weight_kg) values ('c0000000-0000-4000-8000-000000000012', 75.5);
insert into public.books (id, title) values ('c0000000-0000-4000-8000-000000000013', 'Livre test A');
insert into public.book_notes (id, book_id, summary_md, basis) values ('c0000000-0000-4000-8000-000000000014', 'c0000000-0000-4000-8000-000000000013', 'Fiche test', 'general_knowledge');
insert into public.news_items (id, title, url) values ('c0000000-0000-4000-8000-000000000015', 'Actualité test', 'https://test.invalid/news');
insert into public.fire_requests (id, agent_slug, text) values ('c0000000-0000-4000-8000-000000000016', 'jarvis', 'Demande test');
insert into public.books (id, title) values ('c0000000-0000-4000-8000-000000000017', 'Livre test B (sans fiche)');

select is(
  (select count(*)::int from (
      select owner_id from public.goals where id = 'c0000000-0000-4000-8000-000000000001'
      union all select owner_id from public.agent_runs where id = 'c0000000-0000-4000-8000-000000000002'
      union all select owner_id from public.briefings where id = 'c0000000-0000-4000-8000-000000000003'
      union all select owner_id from public.tasks where id = 'c0000000-0000-4000-8000-000000000004'
      union all select owner_id from public.approvals where id = 'c0000000-0000-4000-8000-000000000005'
      union all select owner_id from public.notifications where id = 'c0000000-0000-4000-8000-000000000006'
      union all select owner_id from public.leads where id = 'c0000000-0000-4000-8000-000000000007'
      union all select owner_id from public.job_offers where id = 'c0000000-0000-4000-8000-000000000008'
      union all select owner_id from public.social_posts where id = 'c0000000-0000-4000-8000-000000000009'
      union all select owner_id from public.meals where id = 'c0000000-0000-4000-8000-000000000010'
      union all select owner_id from public.workouts where id = 'c0000000-0000-4000-8000-000000000011'
      union all select owner_id from public.body_metrics where id = 'c0000000-0000-4000-8000-000000000012'
      union all select owner_id from public.books where id = 'c0000000-0000-4000-8000-000000000013'
      union all select owner_id from public.book_notes where id = 'c0000000-0000-4000-8000-000000000014'
      union all select owner_id from public.news_items where id = 'c0000000-0000-4000-8000-000000000015'
      union all select owner_id from public.fire_requests where id = 'c0000000-0000-4000-8000-000000000016'
    ) as r where r.owner_id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  16, 'Sans session, owner_id prend l''identifiant du propriétaire (16 tables)');

-- ---------------------------------------------------------------------------
-- 3. Un compte inconnu (connecté) ne lit ni n'écrit rien
-- ---------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated"}', true);

select is(public.is_owner(), false, 'Le compte inconnu n''est pas propriétaire');

select is_empty($$select id from public.settings$$, 'Inconnu : settings ne renvoie aucune ligne');
select is_empty($$select id from public.goals$$, 'Inconnu : goals ne renvoie aucune ligne');
select is_empty($$select id from public.agents$$, 'Inconnu : agents ne renvoie aucune ligne');
select is_empty($$select id from public.agent_runs$$, 'Inconnu : agent_runs ne renvoie aucune ligne');
select is_empty($$select id from public.briefings$$, 'Inconnu : briefings ne renvoie aucune ligne');
select is_empty($$select id from public.tasks$$, 'Inconnu : tasks ne renvoie aucune ligne');
select is_empty($$select id from public.approvals$$, 'Inconnu : approvals ne renvoie aucune ligne');
select is_empty($$select id from public.notifications$$, 'Inconnu : notifications ne renvoie aucune ligne');
select is_empty($$select id from public.leads$$, 'Inconnu : leads ne renvoie aucune ligne');
select is_empty($$select id from public.job_offers$$, 'Inconnu : job_offers ne renvoie aucune ligne');
select is_empty($$select id from public.social_posts$$, 'Inconnu : social_posts ne renvoie aucune ligne');
select is_empty($$select id from public.meals$$, 'Inconnu : meals ne renvoie aucune ligne');
select is_empty($$select id from public.workouts$$, 'Inconnu : workouts ne renvoie aucune ligne');
select is_empty($$select id from public.body_metrics$$, 'Inconnu : body_metrics ne renvoie aucune ligne');
select is_empty($$select id from public.books$$, 'Inconnu : books ne renvoie aucune ligne');
select is_empty($$select id from public.book_notes$$, 'Inconnu : book_notes ne renvoie aucune ligne');
select is_empty($$select id from public.news_items$$, 'Inconnu : news_items ne renvoie aucune ligne');
select is_empty($$select id from public.fire_requests$$, 'Inconnu : fire_requests ne renvoie aucune ligne');

select throws_ok($$insert into public.settings (key, value) values ('intrus', '1')$$, '42501', null, 'Inconnu : insertion refusée dans settings');
select throws_ok($$insert into public.goals (domain, title) values ('sport', 'intrus')$$, '42501', null, 'Inconnu : insertion refusée dans goals');
select throws_ok($$insert into public.agents (slug, name, role) values ('intrus', 'intrus', 'intrus')$$, '42501', null, 'Inconnu : insertion refusée dans agents');
select throws_ok($$insert into public.agent_runs (agent_slug, status) values ('jarvis', 'ok')$$, '42501', null, 'Inconnu : insertion refusée dans agent_runs');
select throws_ok($$insert into public.briefings (kind, content_md) values ('morning', 'intrus')$$, '42501', null, 'Inconnu : insertion refusée dans briefings');
select throws_ok($$insert into public.tasks (title) values ('intrus')$$, '42501', null, 'Inconnu : insertion refusée dans tasks');
select throws_ok($$insert into public.approvals (agent_slug, kind, title) values ('jarvis', 'other', 'intrus')$$, '42501', null, 'Inconnu : insertion refusée dans approvals');
select throws_ok($$insert into public.notifications (title) values ('intrus')$$, '42501', null, 'Inconnu : insertion refusée dans notifications');
select throws_ok($$insert into public.leads (project, company) values ('shakeup', 'intrus')$$, '42501', null, 'Inconnu : insertion refusée dans leads');
select throws_ok($$insert into public.job_offers (company, title, url) values ('intrus', 'intrus', 'https://test.invalid/intrus')$$, '42501', null, 'Inconnu : insertion refusée dans job_offers');
select throws_ok($$insert into public.social_posts (platform, project, draft_md) values ('linkedin', 'perso', 'intrus')$$, '42501', null, 'Inconnu : insertion refusée dans social_posts');
select throws_ok($$insert into public.meals default values$$, '42501', null, 'Inconnu : insertion refusée dans meals');
select throws_ok($$insert into public.workouts (date, type) values (current_date, 'intrus')$$, '42501', null, 'Inconnu : insertion refusée dans workouts');
select throws_ok($$insert into public.body_metrics default values$$, '42501', null, 'Inconnu : insertion refusée dans body_metrics');
select throws_ok($$insert into public.books (title) values ('intrus')$$, '42501', null, 'Inconnu : insertion refusée dans books');
select throws_ok($$insert into public.book_notes (book_id, summary_md, basis) values ('c0000000-0000-4000-8000-000000000017', 'intrus', 'general_knowledge')$$, '42501', null, 'Inconnu : insertion refusée dans book_notes');
select throws_ok($$insert into public.news_items (title, url) values ('intrus', 'https://test.invalid/intrus-news')$$, '42501', null, 'Inconnu : insertion refusée dans news_items');
select throws_ok($$insert into public.fire_requests (agent_slug, text) values ('jarvis', 'intrus')$$, '42501', null, 'Inconnu : insertion refusée dans fire_requests');

select is_empty($$update public.tasks set title = 'pirate' returning id$$, 'Inconnu : aucune tâche modifiable');
select is_empty($$update public.approvals set status = 'approved' returning id$$, 'Inconnu : aucune validation approuvable');
select is_empty($$update public.settings set value = '"x"' returning id$$, 'Inconnu : aucun réglage modifiable');
select is_empty($$delete from public.tasks returning id$$, 'Inconnu : aucune tâche supprimable');
select is_empty($$delete from public.notifications returning id$$, 'Inconnu : aucune notification supprimable');
select throws_ok($$insert into public.tasks (title, owner_id) values ('usurpation', 'aaaaaaaa-0000-4000-8000-000000000001')$$, '42501', null, 'Inconnu : impossible d''écrire au nom du propriétaire');
select throws_ok($$select user_id from private.owner$$, '42501', null, 'Inconnu : schéma private inaccessible');
select throws_ok($$select public.purge_lost_leads()$$, '42501', null, 'Inconnu : purge des leads interdite');

reset role;

-- ---------------------------------------------------------------------------
-- 4. anon (clé publique sans session) ne lit rien
-- ---------------------------------------------------------------------------

set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);

select throws_ok($$select id from public.settings$$, '42501', null, 'anon : lecture refusée sur settings');
select throws_ok($$select id from public.goals$$, '42501', null, 'anon : lecture refusée sur goals');
select throws_ok($$select id from public.agents$$, '42501', null, 'anon : lecture refusée sur agents');
select throws_ok($$select id from public.agent_runs$$, '42501', null, 'anon : lecture refusée sur agent_runs');
select throws_ok($$select id from public.briefings$$, '42501', null, 'anon : lecture refusée sur briefings');
select throws_ok($$select id from public.tasks$$, '42501', null, 'anon : lecture refusée sur tasks');
select throws_ok($$select id from public.approvals$$, '42501', null, 'anon : lecture refusée sur approvals');
select throws_ok($$select id from public.notifications$$, '42501', null, 'anon : lecture refusée sur notifications');
select throws_ok($$select id from public.leads$$, '42501', null, 'anon : lecture refusée sur leads');
select throws_ok($$select id from public.job_offers$$, '42501', null, 'anon : lecture refusée sur job_offers');
select throws_ok($$select id from public.social_posts$$, '42501', null, 'anon : lecture refusée sur social_posts');
select throws_ok($$select id from public.meals$$, '42501', null, 'anon : lecture refusée sur meals');
select throws_ok($$select id from public.workouts$$, '42501', null, 'anon : lecture refusée sur workouts');
select throws_ok($$select id from public.body_metrics$$, '42501', null, 'anon : lecture refusée sur body_metrics');
select throws_ok($$select id from public.books$$, '42501', null, 'anon : lecture refusée sur books');
select throws_ok($$select id from public.book_notes$$, '42501', null, 'anon : lecture refusée sur book_notes');
select throws_ok($$select id from public.news_items$$, '42501', null, 'anon : lecture refusée sur news_items');
select throws_ok($$select id from public.fire_requests$$, '42501', null, 'anon : lecture refusée sur fire_requests');
select throws_ok($$insert into public.tasks (title) values ('anon')$$, '42501', null, 'anon : écriture refusée');
select throws_ok($$select public.owner_id()$$, '42501', null, 'anon : owner_id() non exécutable');

reset role;

-- ---------------------------------------------------------------------------
-- 5. Le propriétaire lit et écrit
-- ---------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}', true);

select is(public.is_owner(), true, 'Le propriétaire est reconnu');

select isnt_empty($$select id from public.settings$$, 'Propriétaire : settings lisible');
select isnt_empty($$select id from public.goals$$, 'Propriétaire : goals lisible');
select isnt_empty($$select id from public.agents$$, 'Propriétaire : agents lisible');
select isnt_empty($$select id from public.agent_runs$$, 'Propriétaire : agent_runs lisible');
select isnt_empty($$select id from public.briefings$$, 'Propriétaire : briefings lisible');
select isnt_empty($$select id from public.tasks$$, 'Propriétaire : tasks lisible');
select isnt_empty($$select id from public.approvals$$, 'Propriétaire : approvals lisible');
select isnt_empty($$select id from public.notifications$$, 'Propriétaire : notifications lisible');
select isnt_empty($$select id from public.leads$$, 'Propriétaire : leads lisible');
select isnt_empty($$select id from public.job_offers$$, 'Propriétaire : job_offers lisible');
select isnt_empty($$select id from public.social_posts$$, 'Propriétaire : social_posts lisible');
select isnt_empty($$select id from public.meals$$, 'Propriétaire : meals lisible');
select isnt_empty($$select id from public.workouts$$, 'Propriétaire : workouts lisible');
select isnt_empty($$select id from public.body_metrics$$, 'Propriétaire : body_metrics lisible');
select isnt_empty($$select id from public.books$$, 'Propriétaire : books lisible');
select isnt_empty($$select id from public.book_notes$$, 'Propriétaire : book_notes lisible');
select isnt_empty($$select id from public.news_items$$, 'Propriétaire : news_items lisible');
select isnt_empty($$select id from public.fire_requests$$, 'Propriétaire : fire_requests lisible');

select lives_ok($$insert into public.tasks (id, title) values ('c0000000-0000-4000-8000-000000000020', 'Tâche du propriétaire')$$, 'Propriétaire : insertion d''une tâche');
select is((select owner_id from public.tasks where id = 'c0000000-0000-4000-8000-000000000020'), 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'Propriétaire : owner_id rempli automatiquement');
select isnt_empty($$update public.tasks set status = 'done' where id = 'c0000000-0000-4000-8000-000000000004' returning id$$, 'Propriétaire : mise à jour d''une tâche');
select is((select done_at is not null from public.tasks where id = 'c0000000-0000-4000-8000-000000000004'), true, 'Propriétaire : done_at rempli quand la tâche est faite');
select isnt_empty($$update public.approvals set status = 'rejected', decided_at = now() where id = 'c0000000-0000-4000-8000-000000000005' returning id$$, 'Propriétaire : décision sur une validation');
select throws_ok($$insert into public.tasks (title, owner_id) values ('usurpation', 'bbbbbbbb-0000-4000-8000-000000000002')$$, '42501', null, 'Propriétaire : impossible d''écrire au nom d''un autre compte');

reset role;
select set_config('request.jwt.claims', '', true);

select is((select title from public.tasks where id = 'c0000000-0000-4000-8000-000000000004'), 'Tâche connecteur', 'La tentative de l''inconnu n''a rien modifié');

-- ---------------------------------------------------------------------------
-- 6. Urgences plafonnées par jour (settings.notification_rules.urgent_max_per_day)
-- ---------------------------------------------------------------------------

insert into public.notifications (agent_slug, level, title) values ('jarvis', 'urgent', 'Urgence 1');
insert into public.notifications (agent_slug, level, title) values ('jarvis', 'urgent', 'Urgence 2');
insert into public.notifications (agent_slug, level, title) values ('jarvis', 'urgent', 'Urgence 3');
insert into public.notifications (agent_slug, level, title) values ('jarvis', 'urgent', 'Urgence 4');

select is(
  (select count(*)::int from public.notifications where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001' and level = 'urgent'),
  3, 'Trois urgences au plus par jour');
select is((select level from public.notifications where title = 'Urgence 4'), 'important', 'La quatrième urgence est rétrogradée en important');

update public.settings set value = jsonb_set(value, '{urgent_max_per_day}', '5')
  where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001' and key = 'notification_rules';
insert into public.notifications (agent_slug, level, title) values ('jarvis', 'urgent', 'Urgence 5');

select is((select level from public.notifications where title = 'Urgence 5'), 'urgent', 'Le plafond suit settings.notification_rules');

-- ---------------------------------------------------------------------------
-- 7. Rétention : leads perdus supprimés après 12 mois
-- ---------------------------------------------------------------------------

insert into public.leads (id, project, company, status, status_changed_at) values
  ('c0000000-0000-4000-8000-000000000018', 'shakeup', 'Perdu il y a 13 mois', 'lost', now() - interval '13 months'),
  ('c0000000-0000-4000-8000-000000000019', 'shakeup', 'Perdu il y a 11 mois', 'lost', now() - interval '11 months');

select lives_ok($$select public.purge_lost_leads()$$, 'La purge s''exécute');
select is((select count(*)::int from public.leads where id = 'c0000000-0000-4000-8000-000000000018'), 0, 'Un lead perdu depuis 13 mois est supprimé');
select is((select count(*)::int from public.leads where id = 'c0000000-0000-4000-8000-000000000019'), 1, 'Un lead perdu depuis 11 mois est conservé');
select is((select count(*)::int from public.leads where id = 'c0000000-0000-4000-8000-000000000007'), 1, 'Un lead actif est conservé');

select * from finish();
rollback;
