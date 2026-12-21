# agents-hub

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
| `mcp_server/` | Serveur FastMCP (outils de lecture, d'écriture et de dépôt d'épisodes, trois tokens) |
| `orchestrator/` | API, routeur, boucle d'agent (6 tours en conversation), client Mistral, coûts, validations, notifications, planification |
| `orchestrator/agents/*.yaml` | 12 agents : assistant, dev, etudes, business, et les 8 agents repris de hapaxio |
| `orchestrator/connectors.yaml` | Connecteurs MCP externes : liste blanche, liste noire, actions soumises à validation |
| `routines/` | Prompts des routines de nuit de la nuit |
| `extension/` | Extension Chrome Autofill : remplit les candidatures, « Ask Mistral » par les routes `/extension/*` |
| `web/static/` | App : `index.html`, `app.js`, `app.css`, `manifest.webmanifest`, `sw.js`, icônes |
| `infra/` | Docker Compose, tunnel Cloudflare, ClickHouse, sauvegardes, clés VAPID, icônes, déploiement |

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

Voir `infra/README.md` : VPS Oracle ARM, Docker Compose, tunnel Cloudflare, Access, app sur le téléphone,
sauvegardes.
