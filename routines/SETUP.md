# Mise en place des agents

Les huit agents de hapaxio tournent sur le serveur de l'app avec l'**API Claude** (clé API, facturation à
l'usage). Le serveur mène la boucle de chaque agent (`apps/web/src/lib/agents/run.ts`) : il envoie le prompt
de l'agent au modèle choisi, exécute ses outils, enregistre la consommation et le résultat dans
`fire_requests`. Ce dossier `routines/` contient les prompts ; le nom vient de l'ancienne version, qui
utilisait les routines Claude Code.

## Avant de commencer

- L'app est déployée sur Vercel et la base Supabase est migrée, avec le compte propriétaire créé (README,
  « Mise en production »).
- Les réglages lus par les agents sont remplis dans `/settings` : identité de l'expéditeur, liste VIP,
  plateformes sociales, zones cibles, CV de référence, critères de stage, objectifs nutrition et sport, budget.

## 1. Clé API et budget

1. Sur console.anthropic.com : **API Keys > Create Key** (un espace de travail dédié à hapaxio est le plus
   simple à suivre). La clé ne s'affiche qu'une fois.
2. Facultatif mais conseillé : **Limits** de l'espace de travail, plafond de dépense mensuel. C'est la
   barrière qui fait foi ; le budget de hapaxio n'est qu'une estimation.
3. Vercel : `ANTHROPIC_API_KEY` (Production, *Sensitive*), puis redéployer.
4. `/settings` > **Budget de l'API Claude** : 20 $ par mois par défaut. Au-delà, plus aucun agent n'est lancé
   jusqu'au 1er du mois suivant (Paris).

## 2. Modèles

Chaque agent a son modèle, choisi dans `/agents` (menu sur la carte, ou « Modèle pour tous… »).
**Haiku 5.5 par défaut.** Prix publics par million de jetons (entrée / sortie) :

| Modèle | Prix | Usage conseillé |
| --- | --- | --- |
| Haiku 5.5 | 0,10 $ / 0,50 $ | Tous les agents pour commencer |
| Sonnet 5.5 | 2 $ / 10 $ | Leads, stage, nutrition si Haiku déçoit |
| Opus 5.5 | 4 $ / 20 $ | Jarvis, social, livres (synthèse, écriture) |
| Fable 5.1 | 10 $ / 50 $ | Ponctuellement, pour une tâche exigeante |

Ordre de grandeur avec Haiku : quelques centimes par jour pour les huit agents ; la recherche web (10 $ les
1000 recherches) pèse souvent plus que les jetons. Le prompt de chaque agent est mis en cache entre les
échanges, ce qui réduit le coût de relecture. Coût réel par exécution : journal de `/agents`.

Sonnet, Opus et Fable ont le repli automatique du serveur : si les filtres de sécurité refusent une demande,
l'API la relance sur un autre modèle au lieu d'échouer.

## 3. Accès à la base : rôle `hapaxio_agent`

L'outil `sql` des agents se connecte à Postgres avec un rôle restreint créé par la migration
`20261102000005_api_agents.sql` : lecture des tables de hapaxio, écriture sur une liste blanche de tables et de
colonnes, aucune suppression, ni réglages, ni file technique, ni décisions de Grégoire (statut des validations,
case « publication auto », corrections de repas). La base fait respecter ces droits, quoi que l'agent écrive.

1. Supabase > SQL Editor :
   `alter role hapaxio_agent with login password '<mot de passe fort : openssl rand -hex 24>';`
2. Supabase > **Connect** > *Transaction pooler* : relever l'hôte et le port (6543). L'utilisateur est
   `hapaxio_agent.<ref du projet>`.
3. Vercel : `AGENT_DATABASE_URL` =
   `postgresql://hapaxio_agent.<ref>:<mot de passe>@<hôte du pooler>:6543/postgres` (*Sensitive*).

## 4. Planification

Les horaires sont ceux du registre (`agents.schedule_cron`, fuseau Europe/Paris). Dans Supabase, pg_cron
appelle `/api/cron/tick` toutes les 5 minutes ; le serveur lance les agents dont un créneau vient de passer
(30 minutes de tolérance, un créneau ne part qu'une fois).

1. Vérifier que `CRON_SECRET` et `NEXT_PUBLIC_SITE_URL` (URL publique en https) sont définis sur Vercel.
2. `/agents` > **Activer la planification** (à refaire après un changement de domaine ou de `CRON_SECRET`).

Le cron Vercel de `vercel.json` n'appelle la même route qu'une fois par jour (compatible plan Hobby) : il sert
de secours pour la purge quotidienne.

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

Livres et veille écrivent avant le briefing de Jarvis ; le bilan nutrition précède le bilan sport. Pour changer
un horaire (SQL Editor) :
`update public.agents set schedule_cron = array['0 9 * * 1'], schedule_label = 'Lundi 09:00' where slug = 'leads';`

## 5. Outils et connecteurs

| Agent | Outils intégrés | Connecteurs MCP facultatifs (`MCP_SERVERS_<SLUG>`) |
| --- | --- | --- |
| `jarvis` | `sql` | Gmail (lire, brouillons), Google Calendar (lecture) |
| `veille` | `sql`, `web_search`, `web_fetch` | — |
| `leads` | `sql`, `web_search`, `web_fetch` | Lusha, Gmail (lire, brouillons) |
| `stage` | `sql`, `web_search`, `web_fetch` | Gmail (lecture) |
| `social` | `sql` | GitHub (lecture), LinkedIn (profil + création de post) |
| `nutrition` | `sql`, `fetch_file` | — |
| `sport` | `sql` | — |
| `livres` | `sql`, `fetch_file` | Google Drive (lecture) |

- `fetch_file` : le serveur télécharge la photo ou le fichier Cloudinary (URL signée lue en base) et le remet au
  modèle. Seules les URL du compte Cloudinary de hapaxio sont acceptées.
- `web_search` / `web_fetch` : outils de l'API, exécutés chez Anthropic (10 à 15 recherches au plus par appel).
- **Sans connecteur**, les agents fonctionnent : Jarvis fait son briefing sans mails ni agenda, leads qualifie
  avec le web, social écrit sans les commits. Le journal le signale (« Gmail non configuré »).

Les connecteurs de claude.ai (Gmail, Lusha, Drive…) ne sont pas utilisables par l'API. Il faut un **serveur
MCP distant** (URL https, jeton éventuel), par exemple chez Composio.

### Composio : un serveur MCP par agent

1. Sur platform.composio.dev, section MCP : créer un serveur par agent (`hapaxio-jarvis`, `hapaxio-social`…),
   limité à ses toolkits et au compte connecté correspondant.
2. Cocher une à une les actions autorisées (tableau ci-dessous), jamais « toutes les actions ».
3. Copier l'URL du serveur (et la clé si Composio en donne une à part). Elle donne accès aux outils : c'est un
   secret.
4. Vercel : `MCP_SERVERS_<SLUG>` en JSON, sur une ligne, puis redéployer :

```json
[{"name": "composio", "url": "https://<url du serveur>", "token": "<jeton Bearer, facultatif>",
  "tools": ["GMAIL_FETCH_EMAILS", "GMAIL_GET_MESSAGE", "GOOGLECALENDAR_EVENTS_LIST"]}]
```

`tools` est une seconde liste blanche, appliquée par l'API : seuls ces outils sont visibles par l'agent, même
si le serveur en expose d'autres. `token` est envoyé en `Authorization: Bearer`. Non vérifié : la façon exacte
dont Composio authentifie un client MCP distant (jeton dans l'URL ou en en-tête). Si l'appel échoue, le journal
de l'agent affiche l'erreur de l'API.

Noms d'actions **indicatifs, non vérifiés** (à retrouver dans le catalogue Composio) :

| Agent | Toolkit | Actions à autoriser | À exclure |
| --- | --- | --- | --- |
| jarvis | gmail | `GMAIL_FETCH_EMAILS`, `GMAIL_GET_MESSAGE` (+ `GMAIL_CREATE_EMAIL_DRAFT` si tu veux des brouillons) | envoi, suppression, archivage, libellés |
| jarvis | googlecalendar | `GOOGLECALENDAR_LIST_CALENDARS`, `GOOGLECALENDAR_EVENTS_LIST`, `GOOGLECALENDAR_FIND_EVENT`, `GOOGLECALENDAR_FIND_FREE_SLOTS` | création, modification, suppression, invitations |
| leads | gmail | lecture et brouillons, comme jarvis | envoi, suppression |
| stage | gmail | `GMAIL_FETCH_EMAILS`, `GMAIL_GET_MESSAGE` | tout le reste, brouillons compris |
| social | github | `GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER`, `GITHUB_LIST_COMMITS`, `GITHUB_GET_A_COMMIT` | toute écriture, secrets |
| social | linkedin | `LINKEDIN_GET_MY_INFO`, `LINKEDIN_CREATE_LINKED_IN_POST` | suppression, commentaires, réactions, messages |
| livres | googledrive | lecture d'un fichier par identifiant ou recherche par nom | création, modification, partage, suppression |

Lusha : utilisable seulement si Lusha fournit un serveur MCP distant (URL + jeton) ; sinon leads s'en passe.

**À ne brancher sur aucun agent** : Firebase (données de production de ShakeUp), Telegram (le serveur envoie
lui-même), Instagram, Stripe, Docusign, Google Sheets, Notion, Vercel. Un outil inattendu est signalé par
l'agent dans son journal (règle commune n°10) : retirer alors l'action du serveur Composio.

## 6. Tester

1. `/agents` : la carte n'affiche plus « Serveur non configuré ».
2. **Lancer maintenant** sur `sport` (le moins coûteux : base seule). Une à deux minutes plus tard, le journal
   « Déclenchements » montre « Terminée », le modèle, le coût et la réponse finale ; « Exécutions » montre la
   ligne `agent_runs` écrite par l'agent.
3. Puis `veille` (recherche web), une photo de repas dans `/health` (`fetch_file`), et Jarvis.

## 7. Entretien

- **Modifier un prompt** : éditer `routines/<slug>.md` ou `routines/common-rules.md`, lancer
  `node routines/build.ts` (régénère `apps/web/src/lib/agents/prompts.generated.ts`), committer, déployer.
  `node routines/build.ts --check` vérifie que le fichier généré est à jour.
- **Clé exposée** (conversation, capture, dépôt) : la révoquer sur console.anthropic.com, en créer une autre,
  mettre à jour `ANTHROPIC_API_KEY` sur Vercel, redéployer. Idem pour le mot de passe de `hapaxio_agent`
  (`alter role … password`) et les URL Composio.
- **Désactiver un agent** : interrupteur dans `/agents` (ni horaire, ni lancement manuel).
- **Garde-fous** : 30 exécutions par heure et par agent, 40 échanges et 250 secondes par exécution, budget
  mensuel. Une exécution en échec écrit une ligne `agent_runs` en erreur et une notification `important`.
