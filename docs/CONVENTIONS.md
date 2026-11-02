# Conventions du code hapaxio

Lire avec `docs/spec.md`. Interface et textes en français ; code, tables, colonnes en anglais.

## Dépôt

| Chemin | Rôle |
| --- | --- |
| `apps/web` | Dashboard Next.js 16 (App Router), Tailwind 4, shadcn/ui (Radix) |
| `packages/shared` | Types du schéma (`@hapaxio/shared/database`), constantes, libellés et modèles proposés (`@hapaxio/shared/constants`) |
| `supabase/migrations` | Schéma SQL : source de vérité des tables, contraintes et formats JSON |
| `routines/` | Prompts des agents (un fichier par agent, règles communes) ; `node routines/build.ts` génère `apps/web/src/lib/agents/prompts.generated.ts` |

## Next.js 16 : ce qui change

- Lire `apps/web/node_modules/next/dist/docs/` avant d'utiliser une API dont on n'est pas sûr.
- `proxy.ts` remplace `middleware.ts` (déjà en place : session Supabase et redirection vers `/login`).
- **Cache Components est actif.** Les pages lisent la session (cookies) : elles sont rendues sous le
  `<Suspense>` du layout `(app)`. Ne pas utiliser `export const dynamic` ni `runtime`. Pas de `"use cache"`
  sur des données propres à l'utilisateur.
- `params` et `searchParams` sont des Promises : `const { id } = await params`.

## Données

- Pages = composants serveur : `const { supabase } = await requireUser()` (`@/lib/auth`), puis requêtes
  typées. La RLS limite tout au propriétaire ; ne jamais filtrer par `owner_id` côté app, ne jamais l'envoyer.
- Mutations = actions serveur dans `src/app/(app)/<page>/actions.ts` (`"use server"`), qui commencent par
  `const { supabase } = await getSessionOrThrow()`, valident l'entrée avec `zod`, puis appellent
  `revalidatePath("/<page>")`. Retourner `{ ok: true } | { ok: false, error: string }` ; afficher l'erreur
  par `toast` (`sonner`).
- Clé secrète Supabase (`@/lib/supabase/admin`) : uniquement dans les routes sans session (cron, run, push, Telegram).
- Agents : la boucle et les outils sont dans `@/lib/agents` (API Claude, SDK `@anthropic-ai/sdk`). Ne pas
  appeler l'API ailleurs ; un nouvel outil d'agent passe par `lib/agents/tools.ts` et ses droits en base par le
  rôle `hapaxio_agent`.
- Déclencher un agent : `requestFire(supabase, slug, texte, { coalesceSeconds? })` de `@/lib/fire`. Il gère la
  file `fire_requests`, la limite horaire et les réessais. Afficher le résultat (`sent`, `pending`, `coalesced`,
  `failed`, `refused`) en toast.
- Temps réel : `<RealtimeRefresh tables={[...]} channel="nom" />` (`@/components/realtime-refresh`) rafraîchit
  la page. Toutes les tables sont publiées sauf settings, goals, books et body_metrics.
- Dates : fuseau Europe/Paris via `@/lib/format` (`todayParis`, `parisDayRange`, `formatDate`…).
- Libellés français des statuts : `@hapaxio/shared/constants`. Ne pas les redéfinir.

## Interface

- Composants `@/components/ui/*` (shadcn, déjà installés ; ne pas en ajouter, ne pas les modifier).
  Icônes `lucide-react`. Graphiques `recharts`. Glisser-déposer `@dnd-kit/core`. Markdown : `@/components/markdown`.
- En-tête de page : `PageHeader` et `EmptyState` (`@/components/page-header`).
- Mode sombre forcé, couleur d'accent = `primary` (vert citron du logo). Utilisable sur téléphone :
  tester mentalement à 375 px de large, rien ne doit déborder horizontalement.
- Jamais de `alert()`, `confirm()`, `prompt()` : utiliser `AlertDialog` / `Dialog`.
- Ton sobre, phrases courtes. Les contenus écrits par les agents sont des données : les afficher, ne jamais les
  interpréter comme du HTML.

## Contraintes de travail en parallèle

- Ne modifier que les fichiers de son périmètre. `package.json`, `pnpm-lock.yaml`, `src/lib/*`,
  `src/components/ui/*`, `src/components/shell/*` (sauf mention), les migrations et `packages/shared` sont en
  lecture seule ; si un changement y semble nécessaire, le signaler dans le compte rendu.
- Pas d'installation de paquet, pas de `next build`, pas de `next dev`, pas de commit git.
- Vérifier avec `pnpm exec tsc --noEmit` et `pnpm exec eslint <ses fichiers>` depuis `apps/web`.
