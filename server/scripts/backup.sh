#!/usr/bin/env bash
# Respaldo de ibaque_infra con pg_dump en formato custom (Fase 4).
#
# Uso:
#   local (Windows + WSL):  wsl -d Ubuntu -- bash scripts/backup.sh
#   servidor (Fase 5):      bash scripts/backup.sh
#
# En producción definir BACKUP_DIR en .env apuntando a un destino FUERA del
# servidor; la copia periódica al destino distante (scp/rsync) se programa en
# la Fase 5 según docs/runbook.md.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "ERROR: falta server/.env" >&2; exit 1; }
set -a
. ./.env
set +a
: "${DATABASE_URL:?DATABASE_URL no definida en .env}"
: "${BACKUP_DIR:=backups}"

mkdir -p "$BACKUP_DIR"
archivo="$BACKUP_DIR/ibaque_infra_$(date +%Y%m%d_%H%M%S).dump"

pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --no-privileges --file="$archivo"

tamano=$(du -h "$archivo" | cut -f1)
echo "OK: $archivo ($tamano)"

# Retención local: conservar los 14 respaldos más recientes.
ls -1t "$BACKUP_DIR"/ibaque_infra_*.dump 2>/dev/null | tail -n +15 | xargs -r rm --
total=$(ls -1 "$BACKUP_DIR" | wc -l)
echo "Retención: $total archivo(s) en $BACKUP_DIR"
