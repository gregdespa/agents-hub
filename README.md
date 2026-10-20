# hapaxio

L'équipe d'agents IA personnelle de Grégoire Desparain : huit « employés » spécialisés (secrétaire, veille,
prospection, stage, réseaux sociaux, nutrition, sport, livres) qui préparent son travail chaque jour, et un
dashboard web pour tout suivre et tout valider. Un seul utilisateur, usage personnel, interface en français.

Principes : une seule source de vérité (Supabase), l'humain décide (aucun mail, post ou candidature ne part
sans validation), peu de bruit (seul Jarvis s'adresse à l'utilisateur), aucune API facturée (les agents sont
des routines Claude Code sur l'abonnement), privé par défaut. Spécification complète : [docs/spec.md](docs/spec.md) ;
règles de code : [docs/CONVENTIONS.md](docs/CONVENTIONS.md).

## Architecture

- **Dashboard** (`apps/web`) : Next.js 16 (App Router), Tailwind, shadcn/ui, hébergé sur Vercel. Connexion par
  lien magique Supabase, un seul compte. Mise à jour en direct par Supabase Realtime. PWA installable.
- **Base** : Supabase (Postgres, Auth, Realtime). RLS sur chaque table : seul le compte propriétaire
  (`private.owner`) lit et écrit. Le navigateur n'utilise que la clé publique.
- **Agents** : une routine Claude Code par agent, créée sur claude.ai, déclenchée par horaire et par appel
  HTTP. Les routines lisent et écrivent dans Supabase avec le connecteur Supabase ; sans session, `owner_id`
  prend automatiquement l'identifiant du propriétaire. Prompts dans [`routines/`](routines/).
- **Routes serveur** (les secrets ne quittent jamais le serveur) :
  - `POST /api/fire/[agent]` : déclenche une routine (jeton lu dans les variables du serveur), avec file
    `fire_requests`, limite horaire et réessais ;
  - `GET /api/cron/tick` : Vercel Cron ; rejoue les déclenchements en attente, relance l'analyse des repas
    oubliés, purge chaque nuit les leads perdus depuis 12 mois ;
  - `POST /api/ingest` : plan B d'écriture signée si le connecteur Supabase manque aux routines ;
  - `POST /api/upload-signature`, `POST /api/approvals/[id]`, `GET /api/export`.
- **Photos et fichiers** : Cloudinary, envoi direct depuis le navigateur signé par le serveur, livraison
  authentifiée (URL signées, aucun lien public devinable).

Flux type : l'utilisateur photographie un repas → le serveur signe l'envoi vers Cloudinary et insère une
ligne `meals` en attente → `requestFire` déclenche la routine `nutrition` → la routine télécharge la photo,
estime les apports et met la ligne à jour → la page `/health` se rafraîchit en direct.

## Arborescence

```
apps/web/                 dashboard Next.js (pages dans src/app/(app), routes dans src/app/api)
  src/lib/                fire.ts (déclenchements), format.ts (dates Europe/Paris), supabase/ (clients)
  vercel.json             tâche planifiée /api/cron/tick
packages/shared/          types du schéma, constantes et libellés, client de l'API des routines
supabase/
  migrations/             schéma, RLS, déclencheurs (source de vérité des tables et formats JSON)
  seed.sql                données de démonstration (local uniquement)
  tests/rls.test.sql      tests pgTAP (RLS, propriétaire, plafond des urgences)
routines/                 prompts des 8 agents, règles communes, guide SETUP.md
  build.ts                assemble routines/dist/<slug>.txt, à coller dans claude.ai
feasibility/              scripts de l'étape 1 (tests de faisabilité)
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
| `OWNER_EMAIL` | `owner@hapaxio.local` (le compte créé par le seed) |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` |
| `CRON_SECRET`, `INGEST_SECRET` | n'importe quelle chaîne longue (`openssl rand -hex 32`) |
| `CLOUDINARY_*`, `ROUTINE_*` | facultatif en local ; sans eux, l'envoi de photo et les déclenchements échouent proprement |

```bash
pnpm dev                       # http://localhost:3000
```

Se connecter avec `owner@hapaxio.local`, puis ouvrir le lien magique reçu dans Mailpit
(http://127.0.0.1:54324). Le seed remplit chaque page avec des données fictives (briefing du jour, validations
de chaque type, leads, offres, repas, séances, poids sur 30 jours, un livre avec son quiz, veille).

Tâche planifiée à la main : `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/tick`
(ajouter `?daily=1` pour forcer la purge quotidienne).

## Mise en production

### 1. Supabase

```bash
supabase login
supabase projects create hapaxio --org-id <org> --region eu-west-3 --db-password '<mot de passe fort>'
supabase link --project-ref <ref du projet>
supabase db push               # migrations uniquement : ne jamais pousser le seed en production
```

Puis, dans le tableau de bord Supabase :

1. **Authentication > Sign In / Providers** : garder le fournisseur Email (lien magique) et **désactiver les
   inscriptions** (« Allow new users to sign up »).
2. **Authentication > Users > Add user > Create new user** : créer le compte propriétaire (adresse =
   `OWNER_EMAIL`, confirmé automatiquement). Le premier compte devient propriétaire et reçoit les 8 agents et
   les réglages par défaut. Le créer avant tout autre compte.
3. **Authentication > URL Configuration** : Site URL = `https://<app>.vercel.app` ; Redirect URLs =
   `https://<app>.vercel.app/**`.
4. **Project Settings > API Keys** : relever l'URL, la clé publishable et la clé secrète.

### 2. Vercel

- Importer le dépôt, **Root Directory = `apps/web`** (framework Next.js, pnpm détecté).
- Variables (Production) : toutes celles de `apps/web/.env.example` avec les valeurs de production :
  Supabase, `OWNER_EMAIL`, `NEXT_PUBLIC_SITE_URL`, Cloudinary, `CRON_SECRET`, `INGEST_SECRET`, et les paires
  `ROUTINE_URL_<SLUG>` / `ROUTINE_TOKEN_<SLUG>` une fois les routines créées. Marquer les secrets *Sensitive*.
- **Cron** : `apps/web/vercel.json` appelle `/api/cron/tick` toutes les 10 minutes ; Vercel envoie
  `Authorization: Bearer <CRON_SECRET>`. Cette fréquence demande le plan Pro. **Plan Hobby** : les crons n'y
  tournent qu'une fois par jour (un déploiement avec `*/10` est refusé). Remplacer alors l'entrée par
  `{"path": "/api/cron/tick?daily=1", "schedule": "0 2 * * *"}` : la purge reste quotidienne, mais les
  réessais et la relance nutrition n'ont lieu qu'une fois par jour. Pour garder les 10 minutes sans plan Pro,
  appeler la même URL avec l'en-tête `Authorization` depuis un planificateur externe (GitHub Actions, par
  exemple).

### 3. Cloudinary

Créer un compte, relever cloud name, API key et API secret (variables `CLOUDINARY_*`, serveur uniquement).
Les envois sont signés par le serveur, dans `hapaxio/meals` (photos) et `hapaxio/books` (textes), en
livraison authentifiée. Les routines nutrition et livres doivent autoriser `res.cloudinary.com` dans leur
environnement réseau.

### 4. Routines

Suivre [routines/SETUP.md](routines/SETUP.md) : création des 8 routines sur claude.ai, prompts à coller
(`node routines/build.ts`), déclencheurs, connecteurs, jetons et variables Vercel, répartition des horaires.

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
plateforme la décoche aussi. La routine social doit disposer d'un connecteur LinkedIn pour publier.

## Tests

```bash
cd apps/web && pnpm exec vitest run      # dates Europe/Paris, file de déclenchement, logique des pages
pnpm --filter @hapaxio/shared test       # client de l'API des routines (node:test)
supabase test db                         # pgTAP : RLS, propriétaire, plafond des urgences (après supabase start)
pnpm typecheck && pnpm lint
node routines/build.ts                   # régénère et vérifie les prompts des routines
```

## Sécurité

- **Jetons des routines** : uniquement dans les variables du serveur (Vercel), jamais dans le navigateur, le
  dépôt ou une conversation. Un jeton qui a fuité (y compris celui collé pendant l'étape 1) se régénère sur
  claude.ai (*Generate token*), puis se remplace sur Vercel. Idem pour `CRON_SECRET`, `INGEST_SECRET`, la clé
  secrète Supabase et le secret Cloudinary : en cas de doute, les renouveler.
- **Base** : RLS sur chaque table, inscriptions désactivées, un seul propriétaire ; la clé secrète ne sert
  qu'aux routes sans session (cron, ingestion, webhook Telegram, push), qui vérifient leur propre secret à
  temps constant. Le jeton du bot Telegram reste sur le serveur ; le webhook exige l'en-tête
  `X-Telegram-Bot-Api-Secret-Token`.
- **Agents** : connecteurs au strict nécessaire (Gmail sans envoi ni suppression), contenu externe traité
  comme une donnée, toute action extérieure soumise à validation dans `/inbox`. L'endpoint d'ingestion refuse
  les suppressions et les colonnes de décision (statut des validations, publication, corrections de repas).
- **Données de santé** : photos en livraison authentifiée, aucun service d'analyse tiers, export complet par
  `/api/export`.
