# Mise en place des routines

Les huit agents de hapaxio sont des routines Claude Code créées à la main sur claude.ai, sur l'abonnement de
Grégoire (aucune API facturée). Ce guide se suit une fois, routine par routine. Claude Code ne peut pas le
faire à ta place : générer les jetons, autoriser les connecteurs et renseigner Vercel sont des actions
manuelles.

## Avant de commencer

- L'app est déployée sur Vercel et la base Supabase est migrée, avec le compte propriétaire créé (voir le
  README, « Mise en production »).
- Les prompts sont à jour : `node routines/build.ts` (régénère `routines/dist/<slug>.txt`).
- Dans `/settings`, renseigne ce que les agents ne doivent pas inventer : identité d'expéditeur, liste VIP,
  plateformes sociales, zones cibles, CV de référence, critères de stage, objectifs nutrition et sport.

## 1. Connecteurs (une fois pour toutes)

Principe (spec, « Sécurité », et règle commune n°10) : chaque routine n'a que les connecteurs de sa mission, et
dans chaque connecteur, seulement les actions dont elle a besoin. Les prompts l'interdisent aussi, mais la
première barrière est la configuration : un outil absent ne peut pas être appelé, même par un mail ou une page
piégés.

### Routine × connecteurs

| Routine | claude.ai | Composio (serveur MCP dédié) | Usage |
| --- | --- | --- | --- |
| `jarvis` | Supabase, Gmail | `hapaxio-jarvis` : googlecalendar en lecture (quand il sera ajouté) | Mails : lire, brouillon seulement sur demande explicite. Agenda : lire. Sans googlecalendar, le briefing indique « Agenda non disponible ». |
| `veille` | Supabase | aucun | Outils web intégrés. |
| `leads` | Supabase, Gmail, Lusha, Legal Data Hunter | aucun | Gmail : repérer les réponses, brouillon seulement sur demande. Lusha : solde vérifié avant chaque recherche. Legal Data Hunter : qualification d'entreprises françaises s'il expose ces données. |
| `stage` | Supabase, Gmail | aucun | Gmail en lecture : réponses des recruteurs (le prompt interdit aussi les brouillons). |
| `social` | Supabase | `hapaxio-social` : github en lecture, linkedin (profil + création de post) | Publication LinkedIn des seuls posts approuvés avec `auto_publish`. Instagram : brouillons dans hapaxio, aucun outil. |
| `nutrition` | Supabase | aucun | — |
| `sport` | Supabase | aucun | Pas de Strava (aucun connecteur disponible). |
| `livres` | Supabase, Google Drive | aucun | Drive en lecture : le fichier indiqué par Grégoire seulement. |

**À ne brancher sur aucune routine** : Firebase (données de production de ShakeUp, confidentielles), le
connecteur Composio générique de claude.ai (il voit tous les toolkits connectés, Firebase compris), Telegram
(c'est le serveur qui envoie les messages), Docusign, Stripe, Gamma, Vercel, Google Sheets, Notion, higgsfield.

### Connecteurs claude.ai (claude.ai/customize/connectors)

| Connecteur | Routines | Réglage |
| --- | --- | --- |
| Supabase | les huit | Autoriser l'organisation qui contient le projet `hapaxio`. Si le connecteur propose de limiter à un projet, choisir `hapaxio`. |
| Gmail | jarvis, leads, stage | Recherche, lecture, création de brouillons. Si l'interface de la routine permet de désactiver des outils, retirer tout envoi, suppression, archivage et libellé (et, pour stage, la création de brouillons) ; sinon les prompts l'interdisent. |
| Lusha | leads | Autoriser ; vérifier le solde de crédits. |
| Legal Data Hunter | leads | Autoriser. Non vérifié : ce qu'il expose (SIREN, activité, effectif, dirigeants). Le prompt s'en sert s'il le peut, sinon se rabat sur l'annuaire public des entreprises. Après le premier lundi, lire le journal de leads : « Legal Data Hunter : données d'entreprise non disponibles » veut dire qu'il est inutile ici et peut être retiré de la routine. |
| Google Drive | livres | Lecture. L'agent n'ouvre que le fichier indiqué (lien dans le livre ou dans la demande). |
| Composio `hapaxio-jarvis` (connecteur personnalisé) | jarvis | Voir ci-dessous. |
| Composio `hapaxio-social` (connecteur personnalisé) | social | Voir ci-dessous. |

### Composio : un serveur MCP par routine

Le connecteur Composio de claude.ai donne accès à tous les toolkits connectés (firebase, github, gmail,
googlesheets, instagram, telegram, linkedin). Pour les routines, créer à la place **un serveur MCP Composio
par routine**, limité à ses toolkits et à ses actions, et l'ajouter sur claude.ai comme connecteur personnalisé.
Les intitulés exacts de l'interface Composio peuvent varier.

1. Sur platform.composio.dev, section MCP : **créer un serveur** (`hapaxio-jarvis` ou `hapaxio-social`).
2. Choisir le ou les toolkits et le compte connecté correspondant (auth config).
3. Dans la liste des outils autorisés, **cocher une à une les actions du tableau** ci-dessous ; ne jamais
   choisir « toutes les actions ».
4. Copier l'URL du serveur. Elle donne accès aux outils : la traiter comme un secret (ni dépôt, ni
   conversation, ni capture).
5. Sur claude.ai/customize/connectors : **Add custom connector**, nom `Composio hapaxio-jarvis` (ou
   `-social`), coller l'URL.
6. Dans la routine, cocher ce connecteur et lui seul côté Composio.
7. Vérifier : dans une conversation où seul ce connecteur est actif, demander la liste des outils disponibles ;
   aucune action d'écriture autre que celles du tableau ne doit apparaître.

Noms d'actions indicatifs, **non vérifiés** : les retrouver dans le catalogue Composio (les noms réels peuvent
différer) et appliquer la règle « lecture seule, sauf la création de post LinkedIn ».

| Serveur | Toolkit | Actions à autoriser | Actions à exclure (liste non exhaustive) |
| --- | --- | --- | --- |
| `hapaxio-jarvis` | googlecalendar | `GOOGLECALENDAR_LIST_CALENDARS`, `GOOGLECALENDAR_EVENTS_LIST`, `GOOGLECALENDAR_FIND_EVENT`, `GOOGLECALENDAR_FIND_FREE_SLOTS` (lecture des disponibilités) | Tout ce qui écrit : `GOOGLECALENDAR_CREATE_EVENT`, `GOOGLECALENDAR_QUICK_ADD`, `GOOGLECALENDAR_UPDATE_EVENT`, `GOOGLECALENDAR_PATCH_EVENT`, `GOOGLECALENDAR_DELETE_EVENT`, `GOOGLECALENDAR_EVENTS_MOVE`, gestion des participants, des agendas et des partages |
| `hapaxio-social` | github | `GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER`, `GITHUB_LIST_COMMITS`, `GITHUB_GET_A_COMMIT` | Tout ce qui écrit ou lit des secrets : création ou modification de fichiers, branches, issues, pull requests, commentaires, releases, workflows, webhooks, secrets, étoiles, suppression de dépôt |
| `hapaxio-social` | linkedin | `LINKEDIN_GET_MY_INFO` (identifiant de l'auteur), `LINKEDIN_CREATE_LINKED_IN_POST` | Suppression de post, commentaires, réactions, partages, messages, pages entreprise, lecture d'autres profils |
| aucun | instagram | — | Toutes, publication comprise (création de média, publication, commentaires, messages) : les posts Instagram restent des brouillons dans hapaxio |
| aucun | gmail (Composio) | — | Toutes, en particulier l'envoi et la suppression : Gmail passe par le connecteur claude.ai |
| aucun | telegram, googlesheets, firebase | — | Toutes |

### Ajouter Google Calendar sur Composio (pour Jarvis)

1. Sur platform.composio.dev, ouvrir le toolkit **Google Calendar** et créer sa configuration
   d'authentification. Si l'interface le permet, ne demander que la portée en lecture
   (`https://www.googleapis.com/auth/calendar.readonly`) ; sinon (configuration gérée par Composio avec accès
   complet), la liste des actions autorisées du serveur `hapaxio-jarvis` reste la barrière.
2. Connecter le compte Google qui porte l'agenda de Grégoire.
3. Créer le serveur `hapaxio-jarvis` avec les seules actions de lecture du tableau, l'ajouter sur claude.ai,
   puis le cocher dans la routine `jarvis`.
4. Tester : dans `/agents`, « Lancer maintenant » sur Jarvis ; le briefing ne doit plus afficher « Agenda non
   disponible ». Le prompt fonctionne sans ce connecteur : rien à modifier quand il arrive.

### Firebase : nulle part

Firebase contient les données de production de ShakeUp. Il n'apparaît dans aucun serveur MCP hapaxio, et le
connecteur Composio générique (qui le voit) n'est attaché à aucune routine. Si un jour une routine affiche un
outil Firebase, la retirer immédiatement : le prompt interdit de l'appeler et le signale dans `agent_runs`.

## 2. Environnements cloud

Les routines tournent dans un environnement Claude Code dont le réseau est filtré.

| Environnement | Réseau | Utilisé par |
| --- | --- | --- |
| `hapaxio` | accès par défaut | jarvis, veille, leads, stage, social, sport |
| `hapaxio-cloudinary` | accès par défaut + domaine autorisé `res.cloudinary.com` | nutrition, livres |

Sans `res.cloudinary.com`, la routine nutrition ne peut pas télécharger les photos (test de faisabilité 1(c)).
Si la veille ou le stage n'arrivent pas à lire certaines pages, ajouter leurs domaines (voir l'en-tête de
`routines/veille.md` et `routines/stage.md`).

**Plan B seulement** (connecteur Supabase indisponible dans les routines) : ajouter à ces environnements les
variables `HAPAXIO_URL` (URL publique de l'app, sans `/` final) et `HAPAXIO_INGEST_SECRET` (même valeur que
`INGEST_SECRET` sur Vercel), et autoriser le domaine de l'app dans le réseau. Voir
`routines/common-rules.md`, « Plan B ».

## 3. Créer une routine (à répéter pour chaque agent)

1. Ouvrir claude.ai/code/routines, **New routine**. Nom = le slug de l'agent (`jarvis`, `veille`…).
2. **Prompt** : coller tout le contenu de `routines/dist/<slug>.txt` (`pbcopy < routines/dist/jarvis.txt`
   sur Mac). Ne pas coller le fichier `.md` : il manquerait les règles communes.
3. **Modèle** : celui du tableau ci-dessous.
4. **Dépôt** : aucun, pour toutes les routines (`social` lit les commits par Composio github, en lecture seule).
5. **Environnement** : celui du tableau de la section 2.
6. **Connecteurs** : uniquement ceux de la section 1 ; retirer tous les autres, en particulier le
   connecteur Composio générique.
7. **Déclencheurs** :
   - horaire : les heures du tableau, en Europe/Paris. Si l'interface demande une expression cron, utiliser
     celle du tableau et vérifier le fuseau affiché ; si elle est en UTC, convertir (07:30 à Paris = 05:30 UTC
     en été, 06:30 UTC en hiver) et revérifier après chaque changement d'heure ;
   - API : ajouter le déclencheur API, puis **Generate token**. L'URL et le jeton ne s'affichent qu'une fois.
8. **Vercel** (Project > Settings > Environment Variables, environnement Production, valeur marquée
   *Sensitive*) : `ROUTINE_URL_<SLUG>` = l'URL du déclencheur, `ROUTINE_TOKEN_<SLUG>` = le jeton
   (slug en majuscules : `ROUTINE_URL_JARVIS`, `ROUTINE_TOKEN_NUTRITION`…). Redéployer pour les prendre en compte.
   Ne colle jamais un jeton dans une conversation, un ticket ou le dépôt.
9. **Lien dans le registre** (facultatif, SQL Editor de Supabase) :
   `update public.agents set routine_ref = '<URL de la page de la routine>' where slug = '<slug>';`
10. **Tester** : dans `/agents`, « Lancer maintenant ». La demande passe en `sent` avec un lien de session ;
    à la fin de la session, une ligne apparaît dans les exécutions de l'agent (`agent_runs`).

## 4. Réglages par routine

| Routine | Déclencheurs horaires (Europe/Paris) | API | Connecteurs | Environnement | Modèle |
| --- | --- | --- | --- | --- | --- |
| `jarvis` | `30 7 * * *` (07:30) et `30 21 * * *` (21:30) | oui : « Demande à Jarvis », demandes Telegram, « Lancer maintenant » | Supabase, Gmail, Composio `hapaxio-jarvis` | `hapaxio` | Opus |
| `veille` | `0 7 * * *` (07:00 ; digest le dimanche dans la même exécution) | oui : « Lancer maintenant » | Supabase | `hapaxio` | Sonnet |
| `leads` | `0 8 * * 1` (lundi 08:00) | oui : demande libre, « Lancer maintenant » | Supabase, Gmail, Lusha, Legal Data Hunter | `hapaxio` | Sonnet |
| `stage` | `0 8 * * *` (08:00 ; point le vendredi dans la même exécution) | oui : candidature précise, « Lancer maintenant » | Supabase, Gmail (lecture) | `hapaxio` | Opus |
| `social` | `0 18 * * 0` (dimanche 18:00) | oui : post précis, « Publication programmée » (serveur), « Lancer maintenant » | Supabase, Composio `hapaxio-social` | `hapaxio` | Opus |
| `nutrition` | `0 17 * * 0` (dimanche 17:00, bilan) | oui : chaque photo (et relance du cron) | Supabase | `hapaxio-cloudinary` | Sonnet |
| `sport` | `0 19 * * 0` (dimanche 19:00, plan et bilan) | oui : après chaque séance, « Lancer maintenant » | Supabase | `hapaxio` | Sonnet |
| `livres` | `30 6 * * *` (06:30) | oui : chaque livre ajouté, « Lancer maintenant » | Supabase, Google Drive | `hapaxio-cloudinary` | Opus |

Les expressions cron sont celles du registre (`public.agents.schedule_cron`, rempli par
`private.bootstrap_owner`) : la page `/agents` s'en sert pour afficher le prochain passage.

## 5. Répartition des horaires

| Heure | Lundi | Mardi à samedi | Dimanche |
| --- | --- | --- | --- |
| 06:30 | livres | livres | livres |
| 07:00 | veille | veille | veille (+ digest) |
| 07:30 | jarvis (matin) | jarvis (matin) | jarvis (matin) |
| 08:00 | stage, leads | stage (+ point le vendredi) | stage |
| 17:00 | | | nutrition (bilan) |
| 18:00 | | | social |
| 19:00 | | | sport (plan et bilan) |
| 21:30 | jarvis (soir) | jarvis (soir) | jarvis (soir, avec la semaine) |

- **Intervalle minimal d'une heure** entre deux exécutions planifiées d'une même routine : la seule routine à
  deux horaires (jarvis) les a à 14 heures d'écart.
- **Ordre voulu** : livres (06:30) et veille (07:00) écrivent avant le briefing de Jarvis (07:30) ; le bilan
  nutrition (17:00) précède le bilan sport (19:00), qui lit les moyennes nutrition ; Jarvis reprend les bilans de
  la semaine le dimanche soir.
- Le lundi à 08:00, stage et leads tournent en même temps : ce sont deux routines distinctes, la limite ne
  s'applique pas entre elles. Pour étaler l'usage, on peut décaler leads à 09:00 ; dans ce cas, mettre à jour
  le registre :
  `update public.agents set schedule_cron = array['0 9 * * 1'], schedule_label = 'Lundi 09:00' where slug = 'leads';`
- **Déclenchements HTTP** : 30 par heure et par routine au maximum. Le serveur compte les envois
  (`fire_requests`), regroupe les photos de repas envoyées dans la même minute et rejoue les demandes refusées
  (cron `/api/cron/tick`).

## 6. Entretien

- **Modifier un prompt** : éditer `routines/<slug>.md` ou `routines/common-rules.md`, lancer
  `node routines/build.ts`, recoller `routines/dist/<slug>.txt` dans la routine, committer les deux.
- **Jeton exposé** (conversation, capture, dépôt) : sur la routine, régénérer le jeton (*Generate token*), mettre à
  jour `ROUTINE_TOKEN_<SLUG>` sur Vercel, redéployer. L'ancien jeton ne doit plus servir.
- **Désactiver un agent** : interrupteur dans `/agents` (le serveur refuse alors de le déclencher) et mettre la
  routine en pause sur claude.ai pour arrêter les exécutions planifiées.
- **Suivi** : `/agents` montre les dernières exécutions et les erreurs ; une routine en panne crée une
  notification `important` reprise dans le briefing.
