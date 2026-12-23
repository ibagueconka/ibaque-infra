#!/usr/bin/env bash
# Respaldo diario de PostgreSQL del stack compose (Fase 5).
# Lo invoca cron (ver provision.sh). Guarda comprimido en BACKUP_DIR
# (por defecto /var/backups/ibaque) con retención de 14 días y tope de tamaño
# BACKUP_MAX_MB (10 GB por defecto; también lo usa el guardián como cuota).
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-/var/backups/ibaque}"
RETENCION="${BACKUP_RETENTION:-14}"
TAMANO_MAX_MB="${BACKUP_MAX_MB:-10240}"
mkdir -p "$BACKUP_DIR"

FECHA="$(date +%Y%m%d-%H%M%S)"
ARCHIVO="$BACKUP_DIR/ibaque_infra-$FECHA.sql.gz"

docker compose exec -T db pg_dump -U ibaque -d ibaque_infra | gzip > "$ARCHIVO"
find "$BACKUP_DIR" -name 'ibaque_infra-*.sql.gz' -mtime +"$RETENCION" -delete

# Recorte por tamaño, de los más antiguos a los más recientes. Nunca se
# elimina el último fichero que queda (mejor un respaldo que ninguno).
while [ "$(du -sm "$BACKUP_DIR" | cut -f1)" -gt "$TAMANO_MAX_MB" ]; do
  TOTAL="$(find "$BACKUP_DIR" -name 'ibaque_infra-*.sql.gz' | wc -l)"
  [ "$TOTAL" -le 1 ] && break
  VIEJO="$(find "$BACKUP_DIR" -name 'ibaque_infra-*.sql.gz' -printf '%T@ %p\n' |
    sort -n | head -1 | cut -d' ' -f2-)"
  rm -f "$VIEJO"
done

echo "respaldo ok: $ARCHIVO"
