# agents-hub : consignes pour les assistants de code

Projet personnel de Grégoire : agents qui partagent un knowledge graph. Code et textes en français.

## Règles qui ne se négocient pas

- **Rien ne part sans validation.** Tout outil qui envoie, publie ou modifie quelque chose à l'extérieur doit être
  dans la liste `approval` de son connecteur (ou `gated=True` pour un outil intégré). Ne jamais ajouter d'envoi
  direct, ni d'outil de suppression.
- **`search_context` n'appelle jamais de LLM** et répond en moins d'une seconde (vérifié par `kg/bench.py`).
- **Aucun secret dans le dépôt** : tout passe par `.env` (modèle : `.env.example`).
- Les agents n'accèdent au graphe que par MCP avec le token de lecture ; l'écriture est réservée aux routines.
  Les sessions Claude de Grégoire (token `claude`) lisent et gèrent les pages, sans toucher aux entités ni aux
  épisodes. Les pages s'indexent sans LLM.
- Les types d'entités et de relations sont des listes fermées (`kg/types.py`) : les étendre là, puis dans
  `routines/ingestion.md`, jamais à la volée.
- Toute écriture du graphe est journalisée par lot et annulable (`python -m kg.cli undo <lot>`).

## Écarts au plan d'origine

- Le serveur MCP est dans `mcp_server/` (un dossier `mcp/` masquerait le SDK `mcp`).
- Troisième token MCP `episode` : l'orchestrateur dépose les échanges bruts, la routine de la nuit en extrait
  les faits.
- Le navigateur de poste de travail ne peut pas servir à des agents sur un serveur : le connecteur `browser` utilise
  Playwright MCP sans interface, en lecture seule (pas de clic ni de saisie).
- WhatsApp passe par WAHA (non officiel) en outils intégrés : lecture libre, envoi soumis à validation.
- **Un seul fournisseur de modèles** : l'orchestrateur n'utilise que Mistral (Small, Medium, Large 4) ; la recherche web
  passe par l'outil `web_search` natif de Mistral (Conversations API). Pas de bot Telegram : tout se fait dans
  l'app (PWA), avec notifications Web Push. Seules les routines de la nuit tournent sur un abonnement, hors de l'app.

## Commandes

```bash
uv run pytest                    # toute la suite, sans service externe
uv run ruff check . && uv run ruff format --check .
uv run python -m kg.bench        # latence de search_context sur un graphe synthétique
```

## Conventions

- Python 3.12, async partout, `ruff` à 110 colonnes.
- Tests : graphe en mémoire (`MemoryBackend`, `HashingEmbedder`), LLM scriptés (`tests/fakes.py`),
  connecteurs MCP réels sur un serveur FastMCP local.
- Agents : un fichier YAML par agent, le slug égal au nom du fichier.
