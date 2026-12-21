# Plan : état d'avancement

Référence : « Plan d'action — App d'agents avec knowledge graph ».

## Code (fait, testé sans services externes)

- [x] Phase 0 : dépôt, `pyproject`, Docker, Compose, `.env.example`
- [x] Phase 1 : knowledge graph (schéma Neo4j, embeddings bge-m3 avec cache, `search_context` < 1 s, collecteurs
      notes, conversations, GitHub, journal et annulation)
- [x] Phase 2 : serveur MCP (lecture, écriture, épisodes ; trois tokens) et prompts des routines
- [x] Phase 3 : orchestrateur (routeur Mistral Small, choix du modèle par difficulté, boucle de 6 tours,
      streaming SSE, plafond de dépense avec repli Large -> Medium -> Small)
- [x] Phase 4 : 12 agents YAML, connecteurs (PostZen, Composio, GitHub, Playwright, WAHA), validations
      (SQLite, carte dans le chat), planification (désactivée par défaut), ingestion de secours Mistral
- [x] Phase 5 : app installable (PWA Liquid Glass, mobile d'abord), notifications Web Push, Boîte de réception,
      brief du matin, ClickHouse (table et vues), alerte à 70 % du plafond
- [x] Mistral uniquement : Small, Medium, Large 4, recherche web native ; Mistral seul, pas de bot Telegram

## Mise en production (à faire par Grégoire)

- [x] VPS Oracle ARM (Ampere A1, 4 OCPU, 24 Go) : voir `infra/README.md`
- [x] Domaine sur Cloudflare, tunnel, application Access (`hub.hapaxio.tech`, `kg.hapaxio.tech`)
- [ ] Clés : Mistral (avec limite de dépense dans la console), ClickHouse Cloud
- [ ] Clés VAPID (`infra/vapid_keys.py`), installation de l'app sur le téléphone, activation des notifications
- [ ] Connecteurs : clé PostZen, session Composio (`la page Connecteurs`) et comptes Google et LinkedIn,
      PAT GitHub lecture seule, QR WhatsApp (WAHA)
- [ ] Routines de nuit : ingestion 03:00 et consolidation 05:30 avec le connecteur MCP `kg.<domaine>/mcp`
      (token d'écriture)
- [ ] Premier remplissage : `kg.cli collect-notes`, `collect-conversations`, `collect-github`
- [ ] Remplacer Mistral Medium (déprécié le 2026-10-31) si l'alias `mistral-medium-latest` disparaît
- [ ] Vérifier le prix de Medium et celui de la recherche web Mistral dans `orchestrator/llm/pricing.py`
- [ ] Adapter les prompts repris de hapaxio (`orchestrator/prompts/hapaxio/`) : ils citent encore
      `MCP_SERVERS_*` et les noms d'outils Composio de hapaxio
- [x] hapaxio (Next.js + API Claude) arrêté le 2026-12-21 ; son extension de candidature est reprise dans `extension/`
- [ ] Extension : `EXTENSION_TOKEN` dans `.env`, service token Cloudflare Access, options de l'extension
