# hapaxio

L'équipe d'agents IA personnelle de Grégoire Desparain : huit « employés » spécialisés (secrétaire, veille,
prospection, stage, réseaux sociaux, nutrition, sport, livres) qui préparent son travail chaque jour, et un
dashboard web pour tout suivre et tout valider. Un seul utilisateur, usage personnel, interface en français.

Principes : une seule source de vérité (Supabase), l'humain décide (aucun mail, post ou candidature ne part
sans validation), peu de bruit (seul Jarvis s'adresse à l'utilisateur), coût maîtrisé (les agents tournent sur
l'API Claude, Haiku par défaut, avec un budget mensuel), privé par défaut. Spécification complète : [docs/spec.md](docs/spec.md) ;
règles de code : [docs/CONVENTIONS.md](docs/CONVENTIONS.md).

## Architecture

- **Dashboard** (`apps/web`) : Next.js 16 (App Router), Tailwind, shadcn/ui, hébergé sur Vercel. Connexion par
  code PIN (vérifié et bloqué en base après trop d'erreurs), un seul compte. Mise à jour en direct par Supabase Realtime. PWA installable.
- **Base** : Supabase (Postgres, Auth, Realtime). RLS sur chaque table : seul le compte propriétaire
  (`private.owner`) lit et écrit. Le navigateur n'utilise que la clé publique.
- **Agents** : exécutés par le serveur avec l'API Claude (`apps/web/src/lib/agents`, SDK `@anthropic-ai/sdk`).
  Modèle choisi par agent dans `/agents` (Haiku 5.5 par défaut), consommation et coût enregistrés à chaque
  exécution, budget mensuel dans `/settings`. Outils : `sql` (Postgres avec le rôle restreint `hapaxio_agent`,
  droits imposés par la base), `fetch_file` (photos et fichiers Cloudinary), recherche web de l'API, serveurs
  MCP facultatifs (Gmail, agenda, GitHub, LinkedIn…). Sans session, `owner_id` prend automatiquement
  l'identifiant du propriétaire. Prompts dans [`routines/`](routines/), guide dans
  [routines/SETUP.md](routines/SETUP.md).
- **Routes serveur** (les secrets ne quittent jamais le serveur) :
  - `POST /api/fire/[agent]` : déclenche un agent, avec file `fire_requests`, limite horaire, budget et
    réessais ;
  - `POST /api/run` : appel interne (`CRON_SECRET`) qui exécute l'agent en arrière-plan (300 s au plus) ;
  - `GET /api/cron/tick` : toutes les 5 minutes par pg_cron (Supabase) ; lance les agents à l'heure, rejoue
    les déclenchements en attente, relance l'analyse des repas oubliés, purge chaque nuit les leads perdus
    depuis 12 mois ;
  - `POST /api/upload-signature`, `POST /api/approvals/[id]`, `GET /api/export`.
- **Photos et fichiers** : Cloudinary, envoi direct depuis le navigateur signé par le serveur, livraison
  authentifiée (URL signées, aucun lien public devinable).

Flux type : l'utilisateur photographie un repas → le serveur signe l'envoi vers Cloudinary et insère une
ligne `meals` en attente → `requestFire` lance l'agent `nutrition` (`/api/run`) → l'agent lit la photo avec
`fetch_file`, estime les apports et met la ligne à jour avec `sql` → la page `/health` se rafraîchit en direct.

## Arborescence

```
apps/web/                 dashboard Next.js (pages dans src/app/(app), routes dans src/app/api)
  src/lib/                fire.ts (file et budget), agents/ (boucle, outils, tarifs, prompts générés),
                          format.ts (dates Europe/Paris), supabase/ (clients)
  vercel.json             secours quotidien de /api/cron/tick (plan Hobby)
packages/shared/          types du schéma, constantes, libellés et modèles proposés
supabase/
  migrations/             schéma, RLS, déclencheurs (source de vérité des tables et formats JSON)
  seed.sql                données de démonstration (local uniquement)
  tests/rls.test.sql      tests pgTAP (RLS, propriétaire, plafond des urgences)
routines/                 prompts des 8 agents, règles communes, guide SETUP.md
  build.ts                génère apps/web/src/lib/agents/prompts.generated.ts
docs/                     spécification et conventions
```

## Démarrage local

Prérequis : Node 22, pnpm 10, Docker, [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
pnpm install
supabase start                 # Postgres, Auth, Realtime, Studio et Mailpit en local
supabase db reset              # applique les migrations puis supabase/seed.sql
cp apps/web/.env.example apps/web/.env.local
```

Dans `apps/web/.env.local` (valeurs affichées par `supabase status`) :

| Variable | Valeur locale |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `http://127.0.0.1:54321` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | clé « Publishable » (ou anon) |
| `SUPABASE_SECRET_KEY` | clé « Secret » (ou service_role) |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` |
| `CRON_SECRET` | n'importe quelle chaîne longue (`openssl rand -hex 32`) |
| `ANTHROPIC_API_KEY` | ta clé API (sinon les déclenchements échouent proprement) |
| `AGENT_DATABASE_URL` | `postgresql://hapaxio_agent:agent-local@127.0.0.1:54322/postgres` (mot de passe posé par le seed) |
| `CLOUDINARY_*`, `MCP_SERVERS_*` | facultatif en local ; sans eux, l'envoi de photo échoue proprement et les agents se passent des connecteurs |

```bash
pnpm dev                       # http://localhost:3000
```

Se connecter avec le code `0000` (posé par le seed sur le compte `owner@hapaxio.local`). Le seed remplit chaque page avec des données fictives (briefing du jour, validations
de chaque type, leads, offres, repas, séances, poids sur 30 jours, un livre avec son quiz, veille).

Tâche planifiée à la main : `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/tick`
(ajouter `?daily=1` pour forcer la purge quotidienne). En local, pg_cron ne joint pas `localhost` : les
horaires ne partent qu'avec cet appel manuel ; « Lancer maintenant » fonctionne directement.

## Mise en production

### 1. Supabase

```bash
supabase login
supabase projects create hapaxio --org-id <org> --region eu-west-3 --db-password '<mot de passe fort>'
supabase link --project-ref <ref du projet>
supabase db push               # migrations uniquement : ne jamais pousser le seed en production
```

Puis, dans le tableau de bord Supabase :

1. **Authentication > Sign In / Providers** : **désactiver les inscriptions** (« Allow new users to sign up »).
2. **Authentication > Users > Add user > Create new user** : créer le compte propriétaire (ton adresse,
   confirmé automatiquement). Le premier compte devient propriétaire et reçoit les 8 agents et les réglages par
   défaut. Le créer avant tout autre compte.
   Puis, dans le SQL Editor, définir le code de connexion (stocké haché) :
   `insert into private.app_config (key, value) values ('login_pin_hash', extensions.crypt('<code>', extensions.gen_salt('bf'))) on conflict (key) do update set value = excluded.value;`
   La même requête change le code. 5 erreurs en 15 minutes ou 10 en 24 heures bloquent la connexion (alerte
   poussée) ; pour débloquer : `delete from private.login_attempts;`
3. **Authentication > URL Configuration** : Site URL = `https://<app>.vercel.app` ; Redirect URLs =
   `https://<app>.vercel.app/**`.
4. **Project Settings > API Keys** : relever l'URL, la clé publishable et la clé secrète.

### 2. Vercel

- Importer le dépôt, **Root Directory = `apps/web`** (framework Next.js, pnpm détecté).
- Variables (Production) : toutes celles de `apps/web/.env.example` avec les valeurs de production :
  Supabase, `NEXT_PUBLIC_SITE_URL`, Cloudinary, `CRON_SECRET`, `ANTHROPIC_API_KEY`,
  `AGENT_DATABASE_URL`, et les `MCP_SERVERS_<SLUG>` voulus. Marquer les secrets *Sensitive*.
- **Durée des fonctions** : `/api/run` déclare `maxDuration = 300` (5 minutes, possible sur le plan Hobby
  avec Fluid Compute, actif par défaut).
- **Cron** : la cadence de 5 minutes vient de pg_cron dans Supabase (bouton « Activer la planification » de
  `/agents`). `apps/web/vercel.json` n'appelle `/api/cron/tick?daily=1` qu'une fois par jour, en secours
  (compatible plan Hobby).

### 3. Cloudinary

Créer un compte, relever cloud name, API key et API secret (variables `CLOUDINARY_*`, serveur uniquement).
Les envois sont signés par le serveur, dans `hapaxio/meals` (photos) et `hapaxio/books` (textes), en
livraison authentifiée. Les agents nutrition et livres lisent ces fichiers par l'outil `fetch_file` (le
serveur les télécharge, rien à autoriser côté réseau).

### 4. Agents

Suivre [routines/SETUP.md](routines/SETUP.md) : clé API et budget, mot de passe du rôle `hapaxio_agent`,
activation de la planification, choix des modèles, connecteurs MCP facultatifs, premier test.

### 5. Telegram (facultatif)

Un bot personnel sert d'interface mobile : alertes, briefings, photos de repas, demandes à Jarvis.

1. Dans Telegram, écrire à **@BotFather** : `/newbot`, choisir un nom et un identifiant (`…_bot`), relever le
   jeton. Facultatif : `/setcommands` avec `aujourdhui - Priorités et tâches du jour` et `aide - Commandes`.
2. Sur Vercel : `TELEGRAM_BOT_TOKEN` (le jeton) et `TELEGRAM_WEBHOOK_SECRET` (chaîne aléatoire, lettres,
   chiffres, `_` et `-` : `openssl rand -hex 32`). `NEXT_PUBLIC_SITE_URL` doit être l'URL publique en https
   (Telegram ne joint pas `localhost`) et `CRON_SECRET` doit être défini. Redéployer.
3. Dans `/settings` > Telegram : **Connecter Telegram**. Le serveur enregistre le webhook
   (`/api/telegram`), configure l'envoi des alertes par la base (`/api/push`, via `pg_net`) et affiche un lien
   `t.me/<bot>?start=<code>` valable 30 minutes. L'ouvrir sur le téléphone et appuyer sur Démarrer : le bot
   répond « Connecté à hapaxio ». **Envoyer un message test** pour vérifier, **Délier** pour couper.

Commandes : `/aujourdhui` (priorités du briefing et tâches 1 et 2), `/aide`. Une photo (avec légende
facultative) devient un repas analysé par l'agent nutrition, et le résultat revient dans Telegram. Tout autre
texte est transmis à Jarvis, qui répond par une notification poussée sur Telegram. Le bot reçoit aussi les
urgences et les briefings du matin et du soir. Seul le compte lié est écouté ; les autres messages sont ignorés.
Après un changement de `CRON_SECRET` ou de domaine, cliquer de nouveau sur Connecter.

### Publication LinkedIn (opt-in)

Rien n'est publié par défaut. Dans `/social`, un post LinkedIn **approuvé** et **planifié** propose la case
« Publier automatiquement sur LinkedIn à l'heure prévue » (badge « publication auto » sur la carte). La tâche
planifiée déclenche alors l'agent social une fois l'heure passée ; il ne publie que ces posts-là. La case se
décoche tant que le post n'est pas publié ; repasser le post en brouillon, retirer sa date ou changer de
plateforme la décoche aussi. L'agent social doit disposer d'un connecteur LinkedIn (`MCP_SERVERS_SOCIAL`).

## Tests

```bash
cd apps/web && pnpm exec vitest run      # dates, file et budget, boucle d'agent (API simulée), outils, tarifs
pnpm --filter @hapaxio/shared test       # modèles proposés (node:test)
supabase test db                         # pgTAP : RLS, propriétaire, plafond des urgences (après supabase start)
pnpm typecheck && pnpm lint
node routines/build.ts --check           # vérifie que les prompts générés sont à jour
```

## Sécurité

- **Clé API et secrets** : `ANTHROPIC_API_KEY`, `AGENT_DATABASE_URL`, les URL MCP, `CRON_SECRET`, la clé
  secrète Supabase et le secret Cloudinary restent dans les variables du serveur (Vercel), jamais dans le
  navigateur, le dépôt ou une conversation. Une clé qui a fuité se révoque (console.anthropic.com) et se
  remplace sur Vercel. Les anciens jetons de routines claude.ai ne servent plus : les supprimer.
- **Base** : RLS sur chaque table, inscriptions désactivées, un seul propriétaire ; la clé secrète ne sert
  qu'aux routes sans session (cron, run, webhook Telegram, push), qui vérifient leur propre secret à
  temps constant. Le jeton du bot Telegram reste sur le serveur ; le webhook exige l'en-tête
  `X-Telegram-Bot-Api-Secret-Token`.
- **Agents** : outils au strict nécessaire par agent, connecteurs MCP limités par une liste blanche d'outils
  (Gmail sans envoi ni suppression), contenu externe traité comme une donnée, toute action extérieure soumise
  à validation dans `/inbox`. L'outil `sql` se connecte avec le rôle `hapaxio_agent` : aucune suppression,
  aucune écriture des réglages ni des colonnes de décision (statut des validations, publication automatique,
  corrections de repas), imposé par la base. `fetch_file` n'accepte que les URL Cloudinary de hapaxio.
- **Coût** : budget mensuel vérifié avant chaque exécution, 30 exécutions par heure et par agent, 40 échanges
  et 250 secondes par exécution. Doubler avec un plafond de dépense sur console.anthropic.com.
- **Données de santé** : photos en livraison authentifiée, aucun service d'analyse tiers, export complet par
  `/api/export`.
