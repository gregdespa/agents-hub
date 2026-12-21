# agents-hub : guide d'installation et d'exploitation

Des agents personnels qui partagent une mémoire commune : un knowledge graph local (Neo4j + embeddings bge-m3)
que les agents interrogent par MCP, alimenté la nuit par des routines de nuit. Les agents tournent uniquement
sur Mistral : Small pour le routage et le simple, Medium pour le moyen, Large 4 pour le difficile, avec un plafond
de dépense. Tout se passe dans une app installable sur le téléphone (PWA « Liquid Glass ») : chat, validations,
Boîte de réception et notifications push.

Règle de base : **rien ne part sans validation.** Les agents lisent et préparent ; chaque envoi (DM, WhatsApp,
publication, événement d'agenda) crée une demande : notification sur le téléphone, puis carte dans le chat avec le
texte modifiable, Valider ou Refuser.

## Architecture

```
App (PWA) ── chat, validations, notifications ─┐
                                               ▼
                       orchestrateur (FastAPI) ─── Mistral Small / Medium / Large 4 (plafond jour / mois)
                         routeur · boucle d'agent    └─ web_search natif Mistral (Conversations API)
                         validations, notifications, Web Push (SQLite)
                         brief du matin, agents planifiés → Boîte de réception
                               │ MCP (token lecture / épisodes)
                               ▼
                       serveur MCP ── Neo4j (graphe + index vectoriels) ── Ollama bge-m3
                               ▲ MCP (token écriture)
                       routines de nuit : ingestion 03:00, consolidation + brief 05:30

connecteurs : PostZen (Instagram, LinkedIn) · Composio (Gmail, Agenda, LinkedIn) · GitHub (lecture)
              Playwright (navigateur) · WAHA (WhatsApp)
extension Chrome Autofill ── /extension/* (jeton dédié) ── profil, candidatures, « Ask Mistral »
```

| Dossier | Rôle |
|---|---|
| `kg/` | Graphe : types fermés, découpage, embeddings avec cache, `search_context` sans LLM (< 1 s), journal et annulation des écritures, collecteurs, ingestion de secours Mistral |
| `mcp_server/` | Serveur FastMCP (lecture, écriture, épisodes, pages ; quatre tokens, URL secrète pour claude.ai) |
| `orchestrator/` | API, routeur, boucle d'agent (6 tours en conversation), client Mistral, coûts, validations, notifications, planification |
| `orchestrator/agents/*.yaml` | 12 agents : assistant, dev, etudes, business, et les 8 agents repris de hapaxio |
| `orchestrator/connectors.yaml` | Connecteurs MCP externes : liste blanche, liste noire, actions soumises à validation |
| `routines/` | Prompts des routines de nuit de la nuit |
| `extension/` | Extension Chrome Autofill : remplit les candidatures, « Ask Mistral » par les routes `/extension/*` |
| `web/static/` | App : `index.html`, `app.js`, `app.css`, `manifest.webmanifest`, `sw.js`, icônes |
| `infra/` | Docker Compose, tunnel Cloudflare, ClickHouse, sauvegardes, clés VAPID, icônes, déploiement |

## Brancher tes sessions Claude (pages)

Toute session Claude (claude.ai web, mobile, desktop, Claude Code, n'importe quel compte) peut lire et compléter
la mémoire sans dépenser de crédits Mistral : Claude rédige sur l'abonnement, le serveur MCP ne fait qu'indexer
(bge-m3 en local). Les **pages** sont du markdown libre (`hackathons`, `cv`, `projets`…) ; leurs morceaux sont
indexés à l'écriture et ressortent dans `search_context`, y compris pour les agents de l'app.

| Outil | Rôle |
|---|---|
| `search_context` | Faits du graphe et passages de pages pertinents pour une question |
| `list_pages`, `read_page` | Lire les pages |
| `append_to_page` | Ajouter une ligne datée (page créée au besoin) |
| `write_page` | Remplacer tout le texte d'une page (annulable : `kg.cli undo <batch>`) |

1. `.env` : `MCP_TOKEN_CLAUDE=$(openssl rand -hex 32)`, puis relancer le service `mcp`.
2. **claude.ai** (pour chaque compte) : Réglages > Connecteurs > Ajouter un connecteur personnalisé, URL
   `https://kg.<domaine>/c/<MCP_TOKEN_CLAUDE>/mcp`. Les connecteurs claude.ai n'envoient pas d'en-tête : le jeton
   est dans l'URL, garde-la secrète (la changer : nouveau token dans `.env`).
3. **Claude Code** : `claude mcp add --transport http --scope user agents-hub https://kg.<domaine>/mcp
   --header "Authorization: Bearer <MCP_TOKEN_CLAUDE>"`.
4. Pour que chaque session s'en serve seule, dans les préférences du profil claude.ai (ou `~/.claude/CLAUDE.md`) :
   « Pour tout contexte sur moi, consulte agents-hub (`search_context`, `read_page`). Quand je te donne une info
   durable (hackathon, CV, projet), ajoute-la avec `append_to_page`. »

Ce jeton lit le graphe et gère les pages, rien d'autre : ni entités, ni épisodes (qui pourraient déclencher
l'ingestion de secours Mistral).

## Démarrer en local

```bash
uv sync
cp .env.example .env         # renseigner au moins MISTRAL_API_KEY et ORCHESTRATOR_TOKEN
uv run pytest                # sans Neo4j ni clés (graphe en mémoire, LLM simulés, Web Push simulé)
uv run python infra/vapid_keys.py   # clés des notifications push, à copier dans .env

# Graphe en mémoire et embeddings factices, pour essayer sans Neo4j ni Ollama :
KG_BACKEND=memory KG_FAKE_EMBEDDINGS=1 MCP_TOKEN_READ=$(python -c "print('r'*40)") \
  MCP_TOKEN_WRITE=$(python -c "print('w'*40)") MCP_TOKEN_EPISODE=$(python -c "print('e'*40)") \
  uv run python -m mcp_server.server &
uv run uvicorn orchestrator.api:create_app --factory --port 8000   # puis http://localhost:8000
```

Dans le chat : `@agent` choisit l'agent, `/large` force Mistral Large, `/mistral` force Mistral Medium.

Commandes du graphe : `uv run python -m kg.cli {schema,collect-notes,collect-conversations,collect-github,search,stats,undo}`.

## Ajouter un agent

Créer `orchestrator/agents/<slug>.yaml` : `name`, `role`, `default_model` (`mistral-small`, `mistral-medium` ou
`mistral-large`), `tools` (motifs comme `kg:*`, `postzen:list*`, `builtin:web_search`), `web_search_limit`,
`keywords` pour le routeur, `prompt` ou `prompt_files`, et `schedule` (cron) si l'agent doit tourner seul. Aucun
code à écrire. Un outil d'action déclaré dans `approval` d'un connecteur reste soumis à validation, quel que soit
l'agent.

## Déployer

Voir [`infra/README.md`](../infra/README.md) : VPS Oracle ARM, Docker Compose, tunnel Cloudflare, Access, app sur le téléphone,
sauvegardes.
