# Étape 1 — Tests de faisabilité

Objectif (spec, Plan de construction §1) : prouver de bout en bout que (a) une routine écrit
dans Supabase, (b) le serveur déclenche une routine et récupère le lien de session, (c) une
routine télécharge et lit une photo Cloudinary.

## Préparation (manuelle, sur les sites)

1. **Supabase** : créer un projet dédié `hapaxio`, puis exécuter `sql/feasibility.sql`
   dans le SQL Editor.
2. **Connecteur** : sur claude.ai/customize/connectors, autoriser Supabase sur ce projet.
3. **Routine** : sur claude.ai/code/routines, créer la routine `test` avec le prompt de
   `prompts/test-routine.md`, le seul connecteur Supabase, un environnement dont le réseau
   autorise `res.cloudinary.com`, et un déclencheur API. *Generate token* → copier l'URL et
   le jeton.
4. **Cloudinary** : récupérer cloud name, API key et API secret.
5. `cp .env.example .env.local` puis remplir. Ne jamais coller le jeton dans une conversation.

## Les trois tests

| Test | Commande | Accepté si |
| --- | --- | --- |
| 1(a) écriture en base | « Run now » sur la routine `test` | une ligne `1a` dans `feasibility_checks` |
| 1(b) déclenchement serveur | `pnpm fire test` | la commande affiche `ok: true` et un lien de session ; une ligne `1b` apparaît |
| 1(c) photo Cloudinary | `pnpm upload-meal ~/photo.jpg` | une ligne `1c` dont `detail` décrit bien le repas |

Vérifier avec la requête en bas de `sql/feasibility.sql`.

## À noter pendant les tests

- **Forme de la réponse de 1(b)** : `pnpm fire` affiche la réponse brute (`raw`). Si
  `sessionUrl` vaut `null`, relever le vrai nom du champ pour ajuster `extractSessionUrl`.
- **`owner_id` des lignes écrites par la routine** : le connecteur écrit sans session
  utilisateur, donc `auth.uid()` est probablement `null`. Sous RLS, ces lignes seraient
  invisibles depuis le dashboard. À vérifier ici ; l'étape 2 en dépend.
- **Plan B si 1(a) échoue** (connecteur Supabase absent des routines) : endpoint
  d'ingestion HTTPS signé, cf. spec, Risques.

## Code

- `routines.ts` : seul module qui appelle l'API des routines (en préversion). Repris tel
  quel par `POST /api/fire/[agent]` à l'étape 2.
- `pnpm test` : tests unitaires (en-têtes, corps, erreurs rejouables 429/5xx/réseau).
- `pnpm typecheck` : vérification TypeScript.
