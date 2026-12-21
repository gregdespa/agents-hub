#!/bin/sh
# Copie dans le presse-papiers un prompt qui crée les deux routines de nuit d'un coup.
# Le jeton d'écriture est lu sur le serveur et n'est jamais affiché ni écrit sur disque.
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"
HOST="${HUB_SSH:-ubuntu@141.253.109.229}"
KEY="${HUB_SSH_KEY:-$HOME/.ssh/agents_hub_oracle}"
TOKEN="$(ssh -i "$KEY" "$HOST" "grep '^MCP_TOKEN_WRITE=' ~/agents-hub/.env | cut -d= -f2")"
{
  cat <<'HEAD'
Crée deux routines planifiées, exactement comme décrit ci-dessous, sans me poser de question.

1. Ajoute d'abord un connecteur MCP personnalisé :
   - nom : agents-hub
   - URL : https://kg.hapaxio.tech/mcp
   - en-tête : Authorization: Bearer __TOKEN__

2. Routine « Ingestion » : tous les jours à 03:00, fuseau Europe/Paris, connecteur agents-hub.
   Instructions de la routine = tout le texte entre les repères INGESTION.

3. Routine « Consolidation et brief » : tous les jours à 05:30, fuseau Europe/Paris, connecteurs agents-hub
   et, si disponibles sur ce compte, Gmail et Google Agenda (lecture seule). Instructions = tout le texte
   entre les repères CONSOLIDATION.

4. Quand c'est créé, lance chaque routine une fois pour vérifier qu'elle se connecte, puis donne-moi un
   résumé de deux lignes (noms, horaires, résultat des deux essais).

===== INGESTION =====
HEAD
  cat "$DIR/ingestion.md"
  printf '\n===== FIN INGESTION =====\n\n===== CONSOLIDATION =====\n'
  cat "$DIR/consolidation.md"
  printf '\n===== FIN CONSOLIDATION =====\n'
} | sed "s|__TOKEN__|$TOKEN|" | pbcopy
echo "Prompt copié dans le presse-papiers ($(pbpaste | wc -c | tr -d ' ') caractères). Colle-le dans l'autre compte."
