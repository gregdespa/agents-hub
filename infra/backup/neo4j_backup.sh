#!/usr/bin/env bash
# Sauvegarde nocturne de Neo4j vers Oracle Object Storage (bucket compatible S3).
# Crontab de l'hôte : 30 2 * * * /opt/agents-hub/infra/backup/neo4j_backup.sh >> /var/log/agents-hub-backup.log 2>&1
# Prérequis : oci-cli configuré (oci setup config) et OCI_BUCKET défini dans ../../.env.
# Neo4j Community ne sait pas faire de sauvegarde à chaud : le service est arrêté pendant le dump (1 à 2 minutes).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source ../.env; set +a
: "${OCI_BUCKET:?OCI_BUCKET manquant dans .env}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y-%m-%d)"
DUMPS=backup/dumps
mkdir -p "$DUMPS"

docker compose --env-file ../.env stop neo4j
trap 'docker compose --env-file ../.env start neo4j' EXIT
docker compose --env-file ../.env run --rm --no-deps -T neo4j \
  neo4j-admin database dump neo4j --to-path=/backups --overwrite-destination=true
docker compose --env-file ../.env start neo4j
trap - EXIT

FILE="$DUMPS/neo4j-$STAMP.dump"
mv "$DUMPS/neo4j.dump" "$FILE"
oci os object put --bucket-name "$OCI_BUCKET" --file "$FILE" --name "neo4j/$(basename "$FILE")" --force
find "$DUMPS" -name 'neo4j-*.dump' -mtime +2 -delete
# Rétention côté bucket : règle de cycle de vie Oracle (supprimer neo4j/ après $KEEP_DAYS jours).
echo "$(date -Is) sauvegarde envoyée : $(basename "$FILE")"
