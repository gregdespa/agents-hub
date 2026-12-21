#!/usr/bin/env bash
# Déploiement sur le VPS : récupère le code, reconstruit l'image et relance les services modifiés.
# Usage : infra/deploy.sh [--profile whatsapp] [--profile browser]
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
cd infra
docker compose --env-file ../.env "$@" up -d --build --remove-orphans
docker compose --env-file ../.env exec -T mcp python -m kg.cli schema
docker image prune -f >/dev/null
docker compose --env-file ../.env ps
