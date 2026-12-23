#!/usr/bin/env bash
# Ensayo de restauración REAL (Fase 4): restaura el respaldo más reciente (o
# el indicado como primer argumento) en una base temporal, compara los conteos
# de todas las tablas con la base de origen y elimina la base temporal al salir.
#
# Uso:
#   local (Windows + WSL):  wsl -d Ubuntu -u root -- bash scripts/restore-check.sh [respaldo.dump]
#   servidor (Fase 5):      sudo -u postgres bash scripts/restore-check.sh [respaldo.dump]
#
# Necesita permiso para CREATE DATABASE: como root usa el rol postgres del
# socket; si no, intenta crearla con el rol de la aplicación (si tiene
# CREATEDB) y en caso contrario pide ejecución como root.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "ERROR: falta server/.env" >&2; exit 1; }
set -a
. ./.env
set +a
: "${DATABASE_URL:?DATABASE_URL no definida en .env}"
: "${BACKUP_DIR:=backups}"

# 1) Respaldo a restaurar: argumento o el más reciente.
dump="${1:-}"
if [ -z "$dump" ]; then
  dump="$(ls -1t "$BACKUP_DIR"/ibaque_infra_*.dump 2>/dev/null | head -1 || true)"
fi
[ -n "${dump:-}" ] && [ -f "$dump" ] || {
  echo "ERROR: no hay respaldo. Ejecuta antes scripts/backup.sh" >&2
  exit 1
}
echo "Respaldo: $dump"

# 2) URL de la base temporal (mismo host/puerto/credenciales, otro nombre).
base="${DATABASE_URL%%\?*}"
url_origen="$base"
url_nuevo="${base%/*}/ibaque_infra_restauracion"

# 3) Crear la base temporal.
crear_bd() {
  if psql --dbname="$url_origen" --no-password --quiet \
    --command="CREATE DATABASE ibaque_infra_restauracion OWNER ibaque" 2>/dev/null; then
    echo "Base temporal creada con el rol de la aplicación."
  elif [ "$(id -u)" = "0" ]; then
    su postgres -c "createdb -O ibaque ibaque_infra_restauracion"
    echo "Base temporal creada con el rol postgres (superusuario)."
  else
    echo "ERROR: sin permiso para CREATE DATABASE. Ejecuta con:" >&2
    echo "  wsl -d Ubuntu -u root -- bash scripts/restore-check.sh $dump" >&2
    exit 1
  fi
}
crear_bd

limpiar_bd() {
  if [ "$(id -u)" = "0" ]; then
    su postgres -c "dropdb --if-exists ibaque_infra_restauracion" || true
  else
    psql --dbname="$url_origen" --no-password --quiet \
      --command="DROP DATABASE IF EXISTS ibaque_infra_restauracion" || true
  fi
}
trap limpiar_bd EXIT

# 4) Restaurar el respaldo.
echo "Restaurando..."
pg_restore --no-owner --no-privileges --dbname="$url_nuevo" "$dump"

# 5) Comparar conteos tabla a tabla contra el origen.
tablas="$(psql --dbname="$url_origen" --no-password --tuples-only --no-align \
  --command="SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name")"

fallos=0
filas=0
printf "%-18s %10s %12s\n" "TABLA" "ORIGEN" "RESTAURADO"
while IFS= read -r tabla; do
  [ -z "$tabla" ] && continue
  a="$(psql --dbname="$url_origen" --no-password --tuples-only --no-align \
    --command="SELECT count(*) FROM \"$tabla\"")"
  b="$(psql --dbname="$url_nuevo" --no-password --tuples-only --no-align \
    --command="SELECT count(*) FROM \"$tabla\"")"
  printf "%-18s %10s %12s\n" "$tabla" "$a" "$b"
  filas=$((filas + 1))
  [ "$a" = "$b" ] || fallos=$((fallos + 1))
done <<<"$tablas"

if [ "$fallos" -eq 0 ] && [ "$filas" -gt 0 ]; then
  echo "RESTAURACIÓN VERIFICADA: $filas/$filas tablas coinciden con el origen."
else
  echo "FALLO: $fallos de $filas tablas no coinciden." >&2
  exit 1
fi
# La base temporal se elimina sola al salir (trap).
