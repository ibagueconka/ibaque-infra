#!/usr/bin/env bash
# Guardián de cuota (Fase 5): recoge las métricas del host y se las pasa a
# `npm run guardian` dentro del contenedor del API, que evalúa los umbrales
# del tier gratuito de Oracle Cloud y deja los avisos en el panel y el outbox.
#
# En el servidor lo invoca cron cada hora (ver provision.sh). En local:
#   GUARDIAN_SALIDA=1 bash deploy/guardian.sh    # solo imprime el JSON
#   GUARDIAN_LOCAL=1  bash deploy/guardian.sh    # llama a npm en ./server
#
# Variables: GUARDIAN_STATE_DIR (por defecto /var/lib/ibaque) guarda el contador
# mensual de tráfico saliente; sin estado previo el conteo empieza en cero.
set -euo pipefail
cd "$(dirname "$0")/.."

ESTADO_DIR="${GUARDIAN_STATE_DIR:-/var/lib/ibaque}"
ESTADO_EGRESS="$ESTADO_DIR/egress-mes.json"

# Variables del despliegue (solo las propias del guardián, y sin hacer source
# del .env completo: un valor con caracteres especiales no debe romper nada).
valor_de_env() {
  [ -f .env ] || return 0
  sed -n "s/^$1=//p" .env | tail -1 | tr -d "\"'"
}
GUARDIAN_OCI="${GUARDIAN_OCI:-$(valor_de_env GUARDIAN_OCI)}"
OCI_COMPARTMENT_OCID="${OCI_COMPARTMENT_OCID:-$(valor_de_env OCI_COMPARTMENT_OCID)}"
OCI_REGION="${OCI_REGION:-$(valor_de_env OCI_REGION)}"

# Número a JSON (vacío o basura → 0).
num() {
  if [[ "${1:-}" =~ ^[0-9]+(\.[0-9]+)?$ ]]; then echo "$1"; else echo 0; fi
}

# --- Disco (volumen de arranque) -------------------------------------------
# El % del volumen que sostiene todo el stack. Oracle exige no pasar de
# 200 GB de block volume; el techo real es el volumen de arranque (50 GB).
DISCO_PCT="$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}')"

# --- Memoria (presión real: 100 % − disponible) ----------------------------
RAM_PCT="$(free -m | awk '/^Mem:/ {if ($2 > 0) printf "%.0f", (($2 - $7) / $2) * 100}')"

# --- CPU instantánea (muestra de 1 s; la de 7 días la calcula la API) ------
CPU_PCT="$(vmstat 1 2 | tail -1 | awk '{print 100 - $15}')"

# --- Respaldos y logs ------------------------------------------------------
RESPALDOS_MB="$(du -sm /var/backups/ibaque 2>/dev/null | cut -f1 || true)"
LOGS_IBQ_MB="$(
  { du -sm /var/log/ibaque-*.log 2>/dev/null || true; } |
    awk '{s += $1} END {print s + 0}'
)"
LOGS_DOCKER_MB="$(
  { find /var/lib/docker/containers -name '*-json.log' -printf '%s\n' 2>/dev/null || true; } |
    awk '{s += $1} END {printf "%.0f", s / 1048576}'
)"

# --- Tráfico saliente del mes (contra la cuota de 10 TB de Always Free) ----
# Contador mensual propio a partir de /sys (sin dependencias); se autcorrige
# cada mes y, si el contador baja (reinicio), se toma como base lo acumulado
# desde el arranque.
IFACE="$(ip -o route show default 2>/dev/null | awk '{print $5; exit}')"
TX_FILE="/sys/class/net/${IFACE:-lo}/statistics/tx_bytes"
TX_ACTUAL=0
[ -r "$TX_FILE" ] && TX_ACTUAL="$(cat "$TX_FILE")"
MES="$(date +%Y-%m)"

MES_ESTADO=""
ACUM=0
TX_ANTERIOR=0
HAY_ESTADO=0
if [ -f "$ESTADO_EGRESS" ]; then
  HAY_ESTADO=1
  # shellcheck disable=SC1090
  . "$ESTADO_EGRESS"
fi

if [ "$HAY_ESTADO" -eq 0 ]; then
  # Primera medición: solo se marca como línea base lo que pese ahora.
  TX_ANTERIOR="$TX_ACTUAL"
  ACUM=0
elif [ "$MES_ESTADO" != "$MES" ]; then
  # Mes nuevo: cuenta solo lo corrido desde la última medición.
  if [ "$TX_ACTUAL" -ge "$TX_ANTERIOR" ]; then
    ACUM=$((TX_ACTUAL - TX_ANTERIOR))
  else
    ACUM=$TX_ACTUAL
  fi
else
  if [ "$TX_ACTUAL" -ge "$TX_ANTERIOR" ]; then
    ACUM=$((ACUM + (TX_ACTUAL - TX_ANTERIOR)))
  else
    ACUM=$((ACUM + TX_ACTUAL))
  fi
fi

mkdir -p "$ESTADO_DIR"
printf 'MES_ESTADO=%s\nACUM=%s\nTX_ANTERIOR=%s\n' \
  "$MES" "$ACUM" "$TX_ACTUAL" >"$ESTADO_EGRESS"
EGRESS_GB=$((ACUM / 1073741824))

LOGS_MB=$((LOGS_IBQ_MB + LOGS_DOCKER_MB))
JSON="$(printf '{"discoPct":%s,"ramPct":%s,"cpuPct":%s,"respaldosMb":%s,"logsMb":%s,"egressGb":%s}' \
  "$(num "$DISCO_PCT")" \
  "$(num "$RAM_PCT")" \
  "$(num "$CPU_PCT")" \
  "$(num "$RESPALDOS_MB")" \
  "$(num "$LOGS_MB")" \
  "$(num "$EGRESS_GB")")"

if [ "${GUARDIAN_SALIDA:-0}" = "1" ]; then
  echo "$JSON"
  exit 0
fi

# --- Métrica propia hacia OCI Monitoring (opcional) -------------------------
# Alimenta la alarma «disco >= 85 %» de la consola de Oracle: el % de disco
# no lo emite Oracle, así que lo publica aquí el guardián (namespace propio
# `ibaque_guardian`, métrica `disco_pct`). Solo con GUARDIAN_OCI=1, `oci`
# instalado y compartimento/ región en el .env (grupo dinámico y política:
# runbook §9). Cualquier fallo es no-op: el aviso interno ya existe igual.
if [ "${GUARDIAN_OCI:-0}" = "1" ] && command -v oci >/dev/null 2>&1 &&
  [ -n "${OCI_COMPARTMENT_OCID:-}" ] && [ -n "${OCI_REGION:-}" ]; then
  TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  DATOS_OCI="$ESTADO_DIR/metrica-oci.json"
  printf '[{"namespace":"ibaque_guardian","compartmentId":"%s","name":"disco_pct","dimensions":{"host":"%s"},"datapoints":[{"timestamp":"%s","value":%s}]}]' \
    "$OCI_COMPARTMENT_OCID" "$(hostname)" "$TS" "$(num "$DISCO_PCT")" >"$DATOS_OCI"
  if ! timeout 60 oci monitoring metric-data post --auth instance_principal \
    --endpoint "https://telemetry-ingestion.${OCI_REGION}.oraclecloud.com" \
    --metric-data "file://$DATOS_OCI" >/dev/null 2>&1; then
    echo "guardián: AVISO, no se pudo publicar disco_pct en OCI Monitoring" >&2
  fi
fi

if [ "${GUARDIAN_LOCAL:-0}" = "1" ]; then
  npm --prefix server run guardian -- "$JSON"
else
  docker compose exec -T api npm run guardian -- "$JSON"
fi
