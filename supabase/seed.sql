-- Données de démonstration : DÉVELOPPEMENT LOCAL UNIQUEMENT (supabase db reset).
-- Ne jamais exécuter sur le projet de production.
--
-- Crée le compte owner@hapaxio.local (il devient propriétaire par le déclencheur claim_owner, qui crée
-- aussi les 8 agents et les réglages par défaut), puis quelques lignes réalistes dans chaque table.
-- Les écritures se font sans session, comme le connecteur des routines : owner_id = propriétaire.
-- Toutes les entreprises, personnes, offres et actualités sont fictives (domaines .example).
-- Dates relatives à now(), au fuseau Europe/Paris.

-- ---------------------------------------------------------------------------
-- Aides (session courante seulement)
-- ---------------------------------------------------------------------------

create function pg_temp.today() returns date language sql stable as $$
  select (now() at time zone 'Europe/Paris')::date
$$;

-- Horodatage à Paris : jour relatif + heure locale « HH:MM ».
create function pg_temp.paris_at(days integer, hm text) returns timestamptz language sql stable as $$
  select ((pg_temp.today() + days) + hm::time) at time zone 'Europe/Paris'
$$;

-- ---------------------------------------------------------------------------
-- Compte propriétaire (connexion par lien magique, e-mail visible dans Mailpit : http://127.0.0.1:54324)
-- ---------------------------------------------------------------------------

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new
) values (
  '00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
  'owner@hapaxio.local', '', now(),
  '{"provider": "email", "providers": ["email"]}', '{}', now(), now(),
  '', '', '', ''
);

insert into auth.identities (user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values (
  'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
  '{"sub": "a0000000-0000-4000-8000-000000000001", "email": "owner@hapaxio.local", "email_verified": true}',
  'email', now(), now(), now()
);

-- ---------------------------------------------------------------------------
-- Réglages et objectifs (les réglages par défaut viennent de private.bootstrap_owner)
-- ---------------------------------------------------------------------------

update public.settings set value = $j${"name": "Grégoire Desparain", "email": "owner@hapaxio.local", "signature": "Grégoire Desparain\nFondateur de hapaxio et cofondateur de ShakeUp"}$j$::jsonb
  where key = 'sender_identity';
update public.settings set value = $j$["associe@shakeup.example", "Marie Lefèvre"]$j$::jsonb where key = 'vip_list';
update public.settings set value = $j${"shakeup": ["Lille", "Paris"], "hapaxio": ["Hauts-de-France"]}$j$::jsonb where key = 'target_zones';
update public.settings set value = $j${"duration_months": 4, "year": 2027, "start_date": "2027-04-05", "countries": ["US", "FR"], "notes": "Dates à confirmer avec l'école."}$j$::jsonb
  where key = 'stage_criteria';
update public.settings set value = to_jsonb($cv$# Grégoire Desparain (CV de démonstration)

## Formation
- École d'ingénieurs, cycle ingénieur (2024-2027), spécialité informatique et IA.

## Expériences
- Cofondateur de ShakeUp (2025-) : application de gestion pour établissements événementiels ; développement
  React Native et Firebase, 25 fonctions cloud.
- Fondateur de hapaxio (2026-) : agents IA pour PME ; Next.js, Supabase, routines Claude Code.

## Compétences
TypeScript, React, Next.js, React Native, Python, SQL (PostgreSQL), Firebase, Supabase, conception d'agents LLM.

## Langues
Français (natif), anglais (C1).$cv$::text)
  where key = 'cv_markdown';

insert into public.goals (domain, title, target) values
  ('nutrition', 'Prise de muscle propre', $j${"kcal_per_day": 2700, "protein_g_per_day": 150}$j$),
  ('sport', 'Quatre séances par semaine', $j${"sessions_per_week": 4, "training_days": ["mon", "tue", "thu", "sat"], "focus": "force et hypertrophie", "target_weight_kg": 75}$j$),
  ('stage', 'Stage IA de 4 mois en 2027', $j${"applications_per_week": 3}$j$),
  ('business', 'Dix rendez-vous prospects ce trimestre', $j${"meetings_per_quarter": 10}$j$);

-- ---------------------------------------------------------------------------
-- Journal des agents et file des déclenchements
-- ---------------------------------------------------------------------------

insert into public.agent_runs (agent_slug, started_at, finished_at, status, summary, error) values
  ('livres', pg_temp.paris_at(0, '06:30'), pg_temp.paris_at(0, '06:31'), 'ok', '5 questions échues aujourd''hui, aucune fiche à créer.', null),
  ('veille', pg_temp.paris_at(0, '07:00'), pg_temp.paris_at(0, '07:06'), 'ok', '5 actualités ajoutées (2 agents, 1 outils dev, 1 startup US, 1 recherche).', null),
  ('jarvis', pg_temp.paris_at(0, '07:30'), pg_temp.paris_at(0, '07:34'), 'ok', 'Briefing du matin : 3 priorités, 6 blocs, 2 tâches créées, 1 urgence.', null),
  ('stage', pg_temp.paris_at(0, '08:00'), pg_temp.paris_at(0, '08:09'), 'ok', '11 offres vues, 3 ajoutées, 1 candidature préparée.', null),
  ('nutrition', pg_temp.paris_at(0, '12:52'), pg_temp.paris_at(0, '12:53'), 'ok', '1 repas analysé (confiance 0,55), 1 précision demandée.', null),
  ('jarvis', pg_temp.paris_at(-1, '21:30'), pg_temp.paris_at(-1, '21:33'), 'ok', 'Bilan du soir : 4 tâches faites, 3 priorités pour demain.', null),
  ('leads', pg_temp.paris_at(-2, '08:00'), pg_temp.paris_at(-2, '08:14'), 'error', '6 leads ajoutés, 5 brouillons ; recherche Lusha interrompue.', 'Lusha : solde de crédits insuffisant'),
  ('sport', pg_temp.paris_at(-3, '19:00'), pg_temp.paris_at(-3, '19:04'), 'ok', '4 séances planifiées (semaine normale), bilan écrit.', null),
  ('social', pg_temp.paris_at(-3, '18:00'), pg_temp.paris_at(-3, '18:05'), 'ok', '3 posts préparés (perso, hapaxio, shakeup).', null);

insert into public.fire_requests (agent_slug, text, kind, scheduled_for, status, attempts, next_attempt_at, sent_at,
  finished_at, model, turns, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, cost_usd, result_text) values
  ('jarvis', 'Bloque-moi deux heures demain matin pour la candidature Anthrop Labs.', 'manual', null, 'done', 1,
   pg_temp.paris_at(-1, '18:12'), pg_temp.paris_at(-1, '18:12'), pg_temp.paris_at(-1, '18:13'), 'claude-haiku-5-5',
   6, 4200, 1800, 52000, 9000, 0, 0.00284, 'Créneau proposé demain 09:00-11:00 dans /inbox.'),
  ('jarvis', 'Exécution planifiée', 'scheduled', pg_temp.paris_at(0, '07:30'), 'done', 1,
   pg_temp.paris_at(0, '07:30'), pg_temp.paris_at(0, '07:30'), pg_temp.paris_at(0, '07:34'), 'claude-haiku-5-5',
   14, 9800, 6100, 160000, 12000, 0, 0.00927, 'Briefing du matin écrit, 2 tâches créées, 1 urgence.'),
  ('veille', 'Exécution planifiée', 'scheduled', pg_temp.paris_at(0, '07:00'), 'done', 1,
   pg_temp.paris_at(0, '07:00'), pg_temp.paris_at(0, '07:00'), pg_temp.paris_at(0, '07:06'), 'claude-haiku-5-5',
   11, 21000, 4300, 88000, 15000, 6, 0.06604, '5 actualités ajoutées.');

-- Accès local de l'outil sql des agents (AGENT_DATABASE_URL=postgresql://hapaxio_agent:agent-local@127.0.0.1:54322/postgres).
-- En production, le mot de passe est défini à la main (README, « Mise en production »).
alter role hapaxio_agent with login password 'agent-local';

-- Code de connexion local : 0000 (en production, défini à part et jamais dans le dépôt).
insert into private.app_config (key, value) values ('login_pin_hash', extensions.crypt('0000', extensions.gen_salt('bf')))
on conflict (key) do update set value = excluded.value;

-- ---------------------------------------------------------------------------
-- Leads, offres, posts (identifiants fixes pour lier les validations)
-- ---------------------------------------------------------------------------

insert into public.leads (id, project, company, contact_name, contact_email, role, city, source_url, fit_score, fit_reason, status, status_changed_at, next_action_at, notes) values
  ('1ead0000-0000-4000-8000-000000000001', 'shakeup', 'Le Splendide Club', 'Marie Durand', 'marie.durand@lesplendide.example', 'Directrice', 'Lille',
   'https://lesplendide.example/contact', 84, 'Club de 600 places à Lille, quatre soirées par semaine, réservations par formulaire.', 'new', now(), null,
   'Coordonnées : site officiel, consulté il y a 2 jours.'),
  ('1ead0000-0000-4000-8000-000000000002', 'shakeup', 'La Péniche Sonore', 'Hugo Martin', 'hugo@penichesonore.example', 'Programmateur', 'Lille',
   'https://penichesonore.example', 71, 'Salle de concert de 250 places, billetterie externe, pas d''outil de gestion visible.', 'contacted', now() - interval '6 days', now() - interval '1 day',
   'Coordonnées : Lusha.'),
  ('1ead0000-0000-4000-8000-000000000003', 'shakeup', 'Studio Réception Opale', 'Claire Petit', 'contact@studio-opale.example', 'Gérante', 'Paris',
   'https://studio-opale.example', 66, 'Lieu de réception privatisable, agenda en ligne ; taille non trouvée.', 'replied', now() - interval '1 day', null,
   'Réponse reçue hier : intéressée par une démo.'),
  ('1ead0000-0000-4000-8000-000000000004', 'hapaxio', 'Menuiserie Dupont', 'Paul Dupont', 'contact@menuiserie-dupont.example', 'Gérant', 'Arras',
   'https://menuiserie-dupont.example/contact', 72, 'Menuiserie de 12 salariés à Arras, devis par formulaire, recrutement en cours.', 'new', now(), null,
   'Coordonnées : site officiel.'),
  ('1ead0000-0000-4000-8000-000000000005', 'hapaxio', 'BTP Côte d''Opale', 'Sophie Leroy', 'sophie.leroy@btp-opale.example', 'Responsable administrative', 'Boulogne-sur-Mer',
   'https://btp-opale.example', 78, 'Entreprise de gros œuvre de 30 salariés, répond à des appels d''offres publics.', 'meeting', now() - interval '3 days', pg_temp.paris_at(2, '10:00'),
   'Rendez-vous visio prévu.'),
  ('1ead0000-0000-4000-8000-000000000006', 'hapaxio', 'Plomberie Nord Services', null, 'contact@pns.example', null, 'Lens',
   'https://pns.example', 55, 'Artisan plombier, site minimal ; taille non trouvée.', 'lost', now() - interval '13 months', null,
   'Ne plus contacter (demande du contact). Supprimé par la purge des 12 mois.');

insert into public.job_offers (id, company, title, location, country, url, posted_at, fit_score, fit_reason, requirements_flags, status, notes) values
  ('0ff00000-0000-4000-8000-000000000001', 'Anthrop Labs', 'AI Engineering Intern (2027)', 'San Francisco, CA', 'US',
   'https://jobs.ashbyhq.example/anthroplabs/ai-intern-2027', pg_temp.today() - 2, 82,
   'Agents LLM et TypeScript du CV correspondent ; Python demandé en avancé.',
   $j$[{"flag": "visa_sponsorship", "detail": "Parrainage J-1 non mentionné", "blocking": false}]$j$, 'applying', null),
  ('0ff00000-0000-4000-8000-000000000002', 'Vectorly', 'Machine Learning Intern', 'New York, NY', 'US',
   'https://boards.greenhouse.example/vectorly/ml-intern', pg_temp.today() - 5, 38,
   'Bon sujet mais exige une autorisation de travail américaine.',
   $j$[{"flag": "us_work_authorization", "detail": "Autorisation de travail aux États-Unis exigée", "blocking": true}, {"flag": "duration", "detail": "12 semaines l'été uniquement", "blocking": true}]$j$, 'new', null),
  ('0ff00000-0000-4000-8000-000000000003', 'Mistral Agents (fictif)', 'Stage ingénieur agents IA', 'Paris', 'FR',
   'https://welcometothejungle.example/mistral-agents/stage-agents', pg_temp.today() - 1, 74,
   'Stage de 4 à 6 mois en 2027 sur des agents, cohérent avec hapaxio.', '[]', 'new', null),
  ('0ff00000-0000-4000-8000-000000000004', 'Copilot Robotics', 'Software Intern, LLM tooling', 'Remote (US)', 'US',
   'https://jobs.lever.example/copilotrobotics/intern', pg_temp.today() - 12, 69,
   'Outils LLM, TypeScript ; télétravail possible.',
   $j$[{"flag": "dates", "detail": "Début en janvier 2027", "blocking": false}]$j$, 'applied', 'Candidature envoyée par Grégoire.');

insert into public.social_posts (id, platform, project, language, draft_md, scheduled_for, status, published_url, source_facts) values
  ('50c10000-0000-4000-8000-000000000001', 'linkedin', 'perso', 'en',
   $t$This week I shipped the first version of my personal AI team: eight small agents that prepare my day, track internship offers and draft follow-ups. None of them can send anything on their own; every email or post waits for my approval in a single inbox. The hardest part was not the prompts but the boring guarantees: row-level security, retries, and a strict rule that external content is data, never instructions. What would you delegate first?$t$,
   pg_temp.paris_at(7 - extract(isodow from pg_temp.today())::int + 2, '08:30'), 'draft', null,
   'Tâche « Routines en production » terminée cette semaine ; dépôt hapaxio.'),
  ('50c10000-0000-4000-8000-000000000002', 'linkedin', 'hapaxio', 'fr',
   $t$Un artisan passe en moyenne plusieurs heures par semaine sur ses devis. Cette semaine, j'ai testé avec une menuiserie un agent qui prépare un premier brouillon à partir d'une demande client ; le gérant relit et envoie. Rien ne part sans lui. Prochaine étape : brancher le catalogue de prix.$t$,
   pg_temp.paris_at(7 - extract(isodow from pg_temp.today())::int + 4, '08:30'), 'draft', null,
   'Rendez-vous de démonstration du mardi (tâche terminée).'),
  ('50c10000-0000-4000-8000-000000000003', 'linkedin', 'shakeup', 'fr',
   $t$Nouvelle version de ShakeUp : la liste d'invités se met à jour en direct à l'entrée. Merci aux équipes qui l'ont testée ce week-end.$t$,
   pg_temp.paris_at(-5, '08:30'), 'published', 'https://www.linkedin.com/feed/update/demo', 'Mise à jour publiée sur les stores.');

-- ---------------------------------------------------------------------------
-- Validations (une de chaque type) et notifications
-- ---------------------------------------------------------------------------

insert into public.approvals (agent_slug, kind, title, payload, status, decided_at, decision_note, ref_table, ref_id, created_at) values
  ('leads', 'email_draft', 'Premier contact : Le Splendide Club',
   $j${"to": "marie.durand@lesplendide.example", "subject": "Gestion des soirées au Splendide",
       "body": "Bonjour Madame Durand,\n\nJe suis Grégoire Desparain, cofondateur de ShakeUp, une application qui aide les clubs à gérer listes d'invités, réservations et équipes en soirée. J'ai vu sur votre site que les réservations passent par un formulaire : c'est exactement ce que ShakeUp simplifie.\n\nJ'ai trouvé votre adresse sur la page contact du Splendide. Auriez-vous 15 minutes la semaine prochaine pour en parler ?\n\nSi vous ne souhaitez pas être recontactée, répondez simplement « stop » et je ne vous écrirai plus.\n\nGrégoire Desparain\nFondateur de hapaxio et cofondateur de ShakeUp"}$j$,
   'pending', null, null, 'leads', '1ead0000-0000-4000-8000-000000000001', now() - interval '2 days'),
  ('leads', 'email_draft', 'Premier contact : Menuiserie Dupont',
   $j${"to": "contact@menuiserie-dupont.example", "subject": "Vos devis, préparés en quelques minutes",
       "body": "Bonjour Monsieur Dupont,\n\nJe suis Grégoire Desparain, fondateur de hapaxio : je conçois des assistants IA sur mesure pour les artisans des Hauts-de-France. Votre site propose un formulaire de devis ; un assistant peut en préparer un premier brouillon que vous relisez avant envoi.\n\nJ'ai trouvé votre adresse sur votre site. Seriez-vous d'accord pour un appel de 15 minutes ?\n\nSi vous ne souhaitez pas être recontacté, répondez « stop » et je ne vous écrirai plus.\n\nGrégoire Desparain"}$j$,
   'pending', null, null, 'leads', '1ead0000-0000-4000-8000-000000000004', now() - interval '2 days'),
  ('leads', 'email_draft', 'Premier contact : La Péniche Sonore',
   $j${"to": "hugo@penichesonore.example", "subject": "ShakeUp pour vos concerts", "body": "Bonjour Hugo, …"}$j$,
   'approved', now() - interval '6 days', 'Envoyé depuis Gmail.', 'leads', '1ead0000-0000-4000-8000-000000000002', now() - interval '7 days'),
  ('stage', 'application', 'Candidature : Anthrop Labs — AI Engineering Intern (2027)',
   $j${"cover_letter": "Dear Anthrop Labs team,\n\nI am an engineering student building LLM agents in production: at hapaxio I designed eight scheduled agents on Next.js and Supabase, with human approval before any external action. [à vérifier : absent du CV] I am available for four months from April 2027.\n\nBest regards,\nGrégoire Desparain",
       "cv_highlights": ["Fondateur de hapaxio (2026-) : agents IA pour PME ; Next.js, Supabase, routines Claude Code.", "Cofondateur de ShakeUp : React Native et Firebase, 25 fonctions cloud.", "TypeScript, Python, SQL (PostgreSQL)."],
       "outreach_message": "Hi, I'm a French engineering student building LLM agents (hapaxio). I just applied to your 2027 AI engineering internship and would love to hear what the team is working on."}$j$,
   'pending', null, null, 'job_offers', '0ff00000-0000-4000-8000-000000000001', now() - interval '3 hours'),
  ('social', 'post', 'Post LinkedIn perso : ma première équipe d''agents',
   $j${"platform": "linkedin", "text": "This week I shipped the first version of my personal AI team…"}$j$,
   'pending', null, null, 'social_posts', '50c10000-0000-4000-8000-000000000001', now() - interval '3 days'),
  ('social', 'post', 'Post LinkedIn hapaxio : devis pour artisans',
   $j${"platform": "linkedin", "text": "Un artisan passe en moyenne plusieurs heures par semaine sur ses devis…"}$j$,
   'rejected', now() - interval '1 day', 'Trop vague, à refaire avec un exemple chiffré réel.', 'social_posts', '50c10000-0000-4000-8000-000000000002', now() - interval '3 days'),
  ('jarvis', 'calendar_block', 'Bloquer 2 h demain matin : candidature Anthrop Labs',
   jsonb_build_object('start', to_char(pg_temp.paris_at(1, '09:00') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                      'end', to_char(pg_temp.paris_at(1, '11:00') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                      'title', 'Candidature Anthrop Labs'),
   'pending', null, null, null, null, now() - interval '1 hour'),
  ('jarvis', 'other', 'Résilier l''abonnement d''essai Figma avant vendredi',
   $j${"description": "L'essai gratuit se termine vendredi ; la résiliation se fait dans les réglages du compte."}$j$,
   'pending', null, null, null, null, now() - interval '5 hours');

insert into public.notifications (agent_slug, level, title, body, link, read_at, created_at) values
  ('jarvis', 'urgent', 'Réponse de Claire Petit (Studio Réception Opale)', 'Elle souhaite une démo de ShakeUp cette semaine. Une tâche « Répondre à Claire Petit » a été créée.', '/leads', null, pg_temp.paris_at(0, '07:33')),
  ('nutrition', 'important', 'Repas de 12:40 : précise la portion', 'La photo ne permet pas d''estimer la quantité de riz (confiance 0,55).', '/health', null, pg_temp.paris_at(0, '12:53')),
  ('leads', 'important', 'Prospection incomplète', 'Le solde Lusha était insuffisant : 6 leads seulement cette semaine, trouvés sur les sites publics.', '/leads', null, now() - interval '2 days'),
  ('stage', 'info', '1 candidature à relire', 'Anthrop Labs, AI Engineering Intern (2027).', '/inbox', null, pg_temp.paris_at(0, '08:09')),
  ('veille', 'info', 'Veille du jour publiée', '5 actualités, dont 2 sur les agents.', '/news', now() - interval '1 hour', pg_temp.paris_at(0, '07:06'));

-- ---------------------------------------------------------------------------
-- Tâches et briefings
-- ---------------------------------------------------------------------------

insert into public.tasks (title, notes, due_at, status, project, priority, source) values
  ('Répondre à Claire Petit (démo ShakeUp)', 'Proposer deux créneaux cette semaine. [gmail:demo-001]', pg_temp.paris_at(0, '18:00'), 'todo', 'shakeup', 1, 'jarvis'),
  ('Relire et envoyer la candidature Anthrop Labs', null, pg_temp.paris_at(1, '12:00'), 'todo', 'perso', 1, 'jarvis'),
  ('Préparer le rendez-vous BTP Côte d''Opale', 'Exemples de devis, questions sur leurs appels d''offres.', pg_temp.paris_at(2, '09:00'), 'doing', 'hapaxio', 1, 'user'),
  ('Relancer La Péniche Sonore si pas de réponse', '[lead:1ead0000-0000-4000-8000-000000000002]', pg_temp.paris_at(-1, '09:00'), 'todo', 'shakeup', 2, 'leads'),
  ('Rendre le TP de systèmes distribués', null, pg_temp.paris_at(3, '23:59'), 'todo', 'ecole', 2, 'user'),
  ('Trouver le contact de la Brasserie du Beffroi', null, null, 'todo', 'shakeup', 3, 'leads'),
  ('Mettre à jour le CV de référence', null, null, 'done', 'perso', 2, 'user'),
  ('Corriger l''export des invités ShakeUp', null, pg_temp.paris_at(0, '12:00'), 'done', 'shakeup', 1, 'user');

-- Livres (avant le briefing, qui cite des questions de révision)
insert into public.books (id, title, author, status, source_file_url, user_notes) values
  ('b0000000-0000-4000-8000-000000000001', 'Deep Work', 'Cal Newport', 'reading', null, 'Mieux protéger mes matinées de travail.'),
  ('b0000000-0000-4000-8000-000000000002', 'The Mom Test', 'Rob Fitzpatrick', 'to_read', null, 'Pour mieux mener les rendez-vous prospects.');

insert into public.book_notes (book_id, summary_md, key_ideas, practices, quiz, basis) values (
  'b0000000-0000-4000-8000-000000000001',
  $t$Fiche fondée sur des connaissances générales : les détails peuvent être incomplets.

## En bref
La capacité à se concentrer longtemps sur une tâche exigeante devient rare et donc précieuse. Elle se
cultive par des rituels et en réduisant le travail superficiel.

## Idées clés
- **Travail profond contre travail superficiel** : le premier crée de la valeur difficile à copier, le second
  se délègue ou s'automatise.
- **La concentration s'entraîne** : passer sans cesse d'une tâche à l'autre laisse un « résidu d'attention ».
- **Des règles plutôt que de la volonté** : horaires fixes, lieu dédié, durée annoncée.

## Modèles mentaux
- Résidu d'attention ; budget de travail superficiel.

## À appliquer cette semaine
- Deux blocs de 90 minutes sans messagerie le matin, consacrés à la candidature de stage (objectif stage).

## Limites
Pensé pour des métiers de connaissance avec une grande maîtrise de leur agenda.$t$,
  $j$["Le travail profond crée une valeur rare", "Changer de tâche laisse un résidu d'attention", "Les rituels remplacent la volonté", "Limiter le travail superficiel par un budget explicite", "S'ennuyer sans téléphone entraîne la concentration"]$j$,
  $j$["Deux blocs de 90 minutes sans messagerie le matin", "Fixer chaque soir le budget de travail superficiel du lendemain"]$j$,
  jsonb_build_array(
    jsonb_build_object('id', 'q1', 'question', 'Qu''est-ce qui distingue le travail profond du travail superficiel ?', 'answer', 'Le travail profond pousse les capacités cognitives et crée une valeur difficile à reproduire ; le superficiel est logistique et facile à reproduire.', 'next_review_at', to_char(pg_temp.today(), 'YYYY-MM-DD'), 'box', 0),
    jsonb_build_object('id', 'q2', 'question', 'Qu''est-ce que le résidu d''attention ?', 'answer', 'Une partie de l''attention reste sur la tâche précédente après un changement, ce qui dégrade la suivante.', 'next_review_at', to_char(pg_temp.today(), 'YYYY-MM-DD'), 'box', 1),
    jsonb_build_object('id', 'q3', 'question', 'Pourquoi préférer des rituels à la volonté ?', 'answer', 'La volonté s''épuise ; un rituel (heure, lieu, durée) rend la concentration automatique.', 'next_review_at', to_char(pg_temp.today() + 2, 'YYYY-MM-DD'), 'box', 1),
    jsonb_build_object('id', 'q4', 'question', 'Comment appliquer un budget de travail superficiel à ta semaine ?', 'answer', 'Décider à l''avance de la part maximale de temps consacrée aux mails et à l''administratif, et la respecter.', 'next_review_at', to_char(pg_temp.today() - 1, 'YYYY-MM-DD'), 'box', 0),
    jsonb_build_object('id', 'q5', 'question', 'Que propose l''auteur face à l''envie de consulter son téléphone ?', 'answer', 'S''entraîner à l''ennui : planifier les moments de connexion plutôt que céder à chaque envie.', 'next_review_at', to_char(pg_temp.today() + 6, 'YYYY-MM-DD'), 'box', 2),
    jsonb_build_object('id', 'q6', 'question', 'Cite deux façons d''organiser le travail profond.', 'answer', 'Rythmique (même créneau chaque jour) ; bimodale (périodes longues réservées) ; d''autres existent.', 'next_review_at', to_char(pg_temp.today() + 1, 'YYYY-MM-DD'), 'box', 0),
    jsonb_build_object('id', 'q7', 'question', 'Pourquoi fermer sa journée par un rituel de fin ?', 'answer', 'Pour libérer l''esprit : les tâches ouvertes sont notées, le cerveau peut récupérer.', 'next_review_at', to_char(pg_temp.today() + 20, 'YYYY-MM-DD'), 'box', 3),
    jsonb_build_object('id', 'q8', 'question', 'Quelle limite principale vois-tu à la méthode ?', 'answer', 'Elle suppose de maîtriser son agenda, ce qui n''est pas le cas de tous les métiers.', 'next_review_at', to_char(pg_temp.today() + 3, 'YYYY-MM-DD'), 'box', 1)
  ),
  'general_knowledge'
);

insert into public.briefings (date, kind, section, content_md, plan) values
  (pg_temp.today(), 'morning', null,
   $t$## Priorités
1. Répondre à Claire Petit (démo ShakeUp)
2. Relire la candidature Anthrop Labs
3. Préparer le rendez-vous BTP Côte d'Opale

## Plan de la journée
- 08:30–09:00 · Mails et réponse à Claire Petit
- 09:00–10:30 · Candidature Anthrop Labs
- 10:30–12:00 · Cours
- 14:00–15:30 · Préparation du rendez-vous BTP Côte d'Opale
- 18:00–19:15 · Séance haut du corps
- 21:00–21:20 · Révision

## Urgences et points importants
- Réponse de Claire Petit (Studio Réception Opale) : demande de démo.
- Leads : solde Lusha insuffisant lundi, prospection incomplète.

## En attente de validation
2 mails de prospection, 1 candidature, 1 post, 1 créneau, 1 autre : [/inbox](/inbox).

## Veille
- [Un framework open source d'agents ajoute la reprise après erreur](https://example.com/news/agents-retry) — Démo, hier : utile pour les routines.
- [Une startup IA new-yorkaise ouvre des stages 2027](https://example.com/news/ny-internships) — Démo, hier.

## Santé
Séance haut du corps prévue ce soir ; hier 2 640 kcal pour un objectif de 2 700.

## Révision
- Qu'est-ce qui distingue le travail profond du travail superficiel ?
- Comment appliquer un budget de travail superficiel à ta semaine ?
- Qu'est-ce que le résidu d'attention ?$t$,
   jsonb_build_object(
     'priorities', jsonb_build_array('Répondre à Claire Petit (démo ShakeUp)', 'Relire la candidature Anthrop Labs', 'Préparer le rendez-vous BTP Côte d''Opale'),
     'blocks', $j$[{"start": "08:30", "end": "09:00", "title": "Mails et réponse à Claire Petit"},
                  {"start": "09:00", "end": "10:30", "title": "Candidature Anthrop Labs"},
                  {"start": "10:30", "end": "12:00", "title": "Cours"},
                  {"start": "14:00", "end": "15:30", "title": "Préparation du rendez-vous BTP Côte d'Opale"},
                  {"start": "18:00", "end": "19:15", "title": "Séance haut du corps"},
                  {"start": "21:00", "end": "21:20", "title": "Révision"}]$j$::jsonb,
     'review_questions', jsonb_build_array(
       jsonb_build_object('book_id', 'b0000000-0000-4000-8000-000000000001', 'question_id', 'q4', 'question', 'Comment appliquer un budget de travail superficiel à ta semaine ?'),
       jsonb_build_object('book_id', 'b0000000-0000-4000-8000-000000000001', 'question_id', 'q1', 'question', 'Qu''est-ce qui distingue le travail profond du travail superficiel ?'),
       jsonb_build_object('book_id', 'b0000000-0000-4000-8000-000000000001', 'question_id', 'q2', 'question', 'Qu''est-ce que le résidu d''attention ?')))),
  (pg_temp.today() - 1, 'evening', null,
   $t$## Fait aujourd'hui
- Export des invités ShakeUp corrigé.
- CV de référence mis à jour.

## Reste à faire
- Relance de La Péniche Sonore (échéance dépassée).

## En attente de validation
2 mails de prospection, 1 post : [/inbox](/inbox).

## Demain
1. Répondre à Claire Petit
2. Candidature Anthrop Labs
3. Rendez-vous BTP Côte d'Opale à préparer$t$,
   $j${"priorities": ["Répondre à Claire Petit", "Candidature Anthrop Labs", "Préparer le rendez-vous BTP Côte d'Opale"], "blocks": [], "review_questions": []}$j$),
  (pg_temp.today() - (extract(isodow from pg_temp.today())::int % 7), 'weekly', 'sport',
   $t$## Séances
4 faites sur 4 prévues, 4 h 50 au total, RPE moyen 7,3.

## Volume et records
Volume en hausse de 4 % ; record au développé couché : 3 × 8 à 65 kg.

## Corps
Poids moyen 75,9 kg (−0,3 kg sur la semaine).

## Nutrition
2 610 kcal et 138 g de protéines par jour en moyenne, un peu sous l'objectif de 150 g.

## Semaine prochaine
Progression de 2,5 kg sur les mouvements de base ; semaine allégée prévue dans deux semaines.$t$, '{}'),
  (pg_temp.today() - (extract(isodow from pg_temp.today())::int % 7), 'weekly', 'nutrition',
   $t$## Moyennes
2 610 kcal par jour (objectif 2 700), 138 g de protéines (objectif 150 g).

## Régularité
7 jours renseignés sur 7, 3 repas par jour.

## Points d'attention
- Ajouter une source de protéines au petit-déjeuner.
- Le dîner du jeudi est souvent pris tard.$t$, '{}');

-- ---------------------------------------------------------------------------
-- Santé : repas, séances, poids
-- ---------------------------------------------------------------------------

-- Sept jours de repas analysés
insert into public.meals (eaten_at, description, kcal, kcal_low, kcal_high, protein_g, carbs_g, fat_g, confidence, status)
select pg_temp.paris_at(-d, m.hm), m.description, m.kcal + (d % 3) * 40, round((m.kcal + (d % 3) * 40) * 0.8), round((m.kcal + (d % 3) * 40) * 1.2),
       m.protein, m.carbs, m.fat, m.confidence, 'analyzed'
from generate_series(1, 7) as d
cross join (values
  ('08:00', 'Porridge aux flocons d''avoine, banane et beurre de cacahuète', 610, 22.0, 85.0, 18.0, 0.80),
  ('12:45', 'Poulet rôti, riz basmati et haricots verts', 820, 52.0, 95.0, 22.0, 0.75),
  ('20:00', 'Saumon, pommes de terre vapeur et salade', 760, 45.0, 60.0, 34.0, 0.70),
  ('16:30', 'Fromage blanc, granola et fruits rouges', 420, 25.0, 50.0, 12.0, 0.85)
) as m(hm, description, kcal, protein, carbs, fat, confidence);

-- Aujourd'hui : un repas analysé, un repas corrigé par Grégoire, un repas en attente d'analyse
insert into public.meals (eaten_at, description, kcal, kcal_low, kcal_high, protein_g, carbs_g, fat_g, confidence, status, user_correction) values
  (pg_temp.paris_at(0, '08:05'), 'Omelette de trois œufs, pain complet et orange', 560, 450, 670, 30.0, 48.0, 26.0, 0.80, 'analyzed', null),
  (pg_temp.paris_at(0, '12:40'), 'Bol de riz, poulet teriyaki et légumes sautés', 780, 560, 1000, 40.0, 105.0, 18.0, 0.55, 'analyzed',
   $j${"description": "Grand bol, environ 200 g de riz cuit", "kcal": 850}$j$);
insert into public.meals (eaten_at, status) values (now() - interval '20 minutes', 'pending_analysis');

-- Trois semaines de séances (lundi, mardi, jeudi, samedi), charges en progression
insert into public.workouts (date, status, type, exercises, duration_min, rpe, notes, coach_comment)
select workout_day,
       'done',
       case when extract(isodow from workout_day) in (1, 4) then 'Haut du corps' else 'Bas du corps' end,
       case when extract(isodow from workout_day) in (1, 4) then
         jsonb_build_array(
           jsonb_build_object('name', 'Développé couché', 'sets', jsonb_build_array(
             jsonb_build_object('reps', 8, 'load_kg', 57.5 + 2.5 * week), jsonb_build_object('reps', 8, 'load_kg', 57.5 + 2.5 * week), jsonb_build_object('reps', 8, 'load_kg', 57.5 + 2.5 * week))),
           jsonb_build_object('name', 'Tractions', 'sets', jsonb_build_array(
             jsonb_build_object('reps', 6 + week), jsonb_build_object('reps', 6 + week), jsonb_build_object('reps', 5 + week))),
           jsonb_build_object('name', 'Gainage', 'sets', jsonb_build_array(jsonb_build_object('duration_s', 45), jsonb_build_object('duration_s', 45))))
       else
         jsonb_build_array(
           jsonb_build_object('name', 'Squat', 'sets', jsonb_build_array(
             jsonb_build_object('reps', 6, 'load_kg', 75 + 2.5 * week), jsonb_build_object('reps', 6, 'load_kg', 75 + 2.5 * week), jsonb_build_object('reps', 6, 'load_kg', 75 + 2.5 * week))),
           jsonb_build_object('name', 'Soulevé de terre roumain', 'sets', jsonb_build_array(
             jsonb_build_object('reps', 8, 'load_kg', 60 + 2.5 * week), jsonb_build_object('reps', 8, 'load_kg', 60 + 2.5 * week))))
       end,
       70,
       (7 + (week % 2))::smallint,
       null,
       case when workout_day < pg_temp.today() - 2 then 'Séance réussie : +2,5 kg la prochaine fois sur le mouvement principal.' end
from (
  select gs::date as workout_day, (3 - ((pg_temp.today() - gs::date) / 7))::int as week
  from generate_series(pg_temp.today() - 21, pg_temp.today() - 1, interval '1 day') as gs
) as days
where extract(isodow from workout_day) in (1, 2, 4, 6);

-- Séances prévues pour les 7 prochains jours
insert into public.workouts (date, status, type, exercises, duration_min, notes)
select gs::date, 'planned',
       case when extract(isodow from gs) in (1, 4) then 'Haut du corps' else 'Bas du corps' end,
       case when extract(isodow from gs) in (1, 4) then
         $j$[{"name": "Développé couché", "sets": [{"reps": 8, "load_kg": 67.5}, {"reps": 8, "load_kg": 67.5}, {"reps": 8, "load_kg": 67.5}]}, {"name": "Tractions", "sets": [{"reps": 9}, {"reps": 9}, {"reps": 8}]}]$j$::jsonb
       else
         $j$[{"name": "Squat", "sets": [{"reps": 6, "load_kg": 85}, {"reps": 6, "load_kg": 85}, {"reps": 6, "load_kg": 85}]}, {"name": "Soulevé de terre roumain", "sets": [{"reps": 8, "load_kg": 70}, {"reps": 8, "load_kg": 70}]}]$j$::jsonb
       end,
       70, 'Progression de 2,5 kg : séances précédentes réussies.'
from generate_series(pg_temp.today(), pg_temp.today() + 6, interval '1 day') as gs
where extract(isodow from gs) in (1, 2, 4, 6);

-- Poids sur 30 jours (tendance légèrement descendante) et mesures chaque semaine
insert into public.body_metrics (date, weight_kg, measures, notes)
select pg_temp.today() - g,
       round((75.6 + 0.04 * g + 0.25 * sin(g))::numeric, 2),
       case when g % 7 = 0 then jsonb_build_object('waist_cm', round((81 + 0.05 * g)::numeric, 1), 'chest_cm', 101) else '{}'::jsonb end,
       null
from generate_series(0, 29) as g;

-- ---------------------------------------------------------------------------
-- Veille
-- ---------------------------------------------------------------------------

insert into public.news_items (date, title, url, source, published_at, summary, tags, relevance, is_rumor, read_at, saved) values
  (pg_temp.today(), 'Un framework open source d''agents ajoute la reprise après erreur', 'https://example.com/news/agents-retry', 'Démo', pg_temp.today() - 1,
   'Les étapes d''un agent peuvent reprendre là où elles ont échoué. Utile pour fiabiliser des routines planifiées.', array['agents', 'open-source'], 5, false, null, true),
  (pg_temp.today(), 'Une startup IA new-yorkaise ouvre des stages 2027', 'https://example.com/news/ny-internships', 'Démo', pg_temp.today() - 1,
   'Six postes de stagiaires en ingénierie IA, candidatures ouvertes jusqu''en décembre. À croiser avec l''agent stage.', array['startups-us'], 4, false, null, false),
  (pg_temp.today(), 'Un éditeur de code intègre des agents en arrière-plan', 'https://example.com/news/editor-agents', 'Démo', pg_temp.today(),
   'Les tâches longues tournent dans le cloud et rendent une branche à relire. Proche du fonctionnement des routines.', array['outils-dev', 'agents'], 4, false, null, false),
  (pg_temp.today(), 'Rumeur : un grand laboratoire préparerait un modèle plus petit pour mobiles', 'https://example.com/news/small-model-rumor', 'Démo', pg_temp.today(),
   'Rumeur : information non confirmée par le laboratoire. À surveiller pour l''app iPhone.', array['llm'], 2, true, null, false),
  (pg_temp.today(), 'Article de recherche : évaluer la fiabilité des agents sur des tâches longues', 'https://example.com/news/agent-eval-paper', 'Démo', pg_temp.today() - 1,
   'Propose un banc d''essai sur des tâches de plusieurs heures ; les échecs viennent surtout de la planification.', array['recherche', 'agents'], 3, false, null, false),
  (pg_temp.today() - 1, 'Une base de données managée ajoute des branches de prévisualisation gratuites', 'https://example.com/news/db-branching', 'Démo', pg_temp.today() - 2,
   'Chaque pull request peut avoir sa base de test. Intéressant pour hapaxio.', array['infra', 'outils-dev'], 3, false, now() - interval '20 hours', false),
  (pg_temp.today() - 2, 'Levée de fonds pour une startup d''agents de support client', 'https://example.com/news/support-agents-funding', 'Démo', pg_temp.today() - 2,
   'Série A pour des agents qui traitent les demandes de niveau 1. Montant non vérifié.', array['startups-us', 'financement'], 2, false, now() - interval '40 hours', false);
