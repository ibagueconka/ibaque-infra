#!/usr/bin/env bash
# Provisiona un Ubuntu 24.04 LTS para ibaque-infra (Fase 5). Idempotente.
# Ejecutar como root:   bash deploy/provision.sh
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/ibagueconka/ibaque-infra.git}"
DIR="${DIR:-/opt/ibaque-infra}"

[ "$(id -u)" -eq 0 ] || { echo "ERROR: ejecutar como root (sudo bash deploy/provision.sh)"; exit 1; }

echo "==> Paquetes base"
apt-get update -y
DEBIAN_FRONTEND=noninteractive apt-get install -y curl git ufw ca-certificates openssl

echo "==> Firewall (ufw): SSH + 80 + 443"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "==> Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

echo "==> Logs de Docker con rotación (10 MB x 3 por contenedor)"
# Solo la primera vez: si ya existe daemon.json se respeta (no se reinicia
# Docker en contenedores en marcha). Evita que los logs llenen el volumen.
if [ ! -f /etc/docker/daemon.json ]; then
  cat > /etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
JSON
  systemctl restart docker
fi

echo "==> Rotación de /var/log/ibaque-*.log (14 días)"
cat > /etc/logrotate.d/ibaque <<'LR'
/var/log/ibaque-*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
}
LR

echo "==> Usuario sin root para el día a día (ibaque)"
id ibaque >/dev/null 2>&1 || useradd -m -s /bin/bash ibaque
usermod -aG docker ibaque || true

echo "==> Repositorio en $DIR"
if [ ! -d "$DIR/.git" ]; then
  git clone "$REPO_URL" "$DIR"
fi
cd "$DIR"

echo "==> .env inicial (solo si no existe)"
if [ ! -f .env ]; then
  cp .env.example .env
  PASS="$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-24)"
  sed -i "s/^DB_PASSWORD=.*/DB_PASSWORD=$PASS/" .env
  echo "    -> creado $DIR/.env con DB_PASSWORD generado."
fi
chmod 600 .env

# Aviso: los dominios centrales de IbaQué? son api.ibaque.org / panel.ibaque.org
# (ya vienen en .env.example). Cada módulo futuro suma su origen a
# ALLOWED_ORIGINS y, si publica web, su bloque en deploy/Caddyfile.

echo "==> OCI CLI (solo si GUARDIAN_OCI=1 en .env: métrica de disco propia)"
# Alimenta la alarma «disco >= 85 %» de la consola de Oracle (runbook §9).
# Si ya está instalado, no se toca nada; un fallo no detiene la provisión.
if grep -Eq '^GUARDIAN_OCI=1([[:space:]]|$)' .env; then
  if ! command -v oci >/dev/null 2>&1; then
    if curl -fsSL https://raw.githubusercontent.com/oracle/oci-cli/master/scripts/install/install.sh -o /tmp/oci-cli-install.sh &&
      bash /tmp/oci-cli-install.sh --accept-all-defaults \
        --install-dir /usr/local/lib/oci-cli --exec-dir /usr/local/bin \
        >/var/log/oci-cli-install.log 2>&1; then
      echo "    -> oci instalado en /usr/local/bin."
    else
      echo "    -> AVISO: falló la instalación de oci (ver /var/log/oci-cli-install.log)."
    fi
    rm -f /tmp/oci-cli-install.sh
  fi
fi

echo "==> Respaldo diario a las 03:00 (retención 14 días)"
mkdir -p /var/backups/ibaque
cat > /etc/cron.d/ibaque-backup <<'CRON'
0 3 * * * root bash /opt/ibaque-infra/deploy/backup.sh >> /var/log/ibaque-backup.log 2>&1
CRON

echo "==> Reintento de correos cada 30 minutos (no-op sin SMTP_HOST)"
cat > /etc/cron.d/ibaque-emails <<'CRON'
*/30 * * * * root cd /opt/ibaque-infra && docker compose exec -T api npm run emails:retry >> /var/log/ibaque-emails.log 2>&1
CRON

echo "==> Boletín automático cada 30 minutos (no-op sin BLOG_URL)"
cat > /etc/cron.d/ibaque-newsletter <<'CRON'
*/30 * * * * root cd /opt/ibaque-infra && docker compose exec -T api npm run newsletter:send >> /var/log/ibaque-newsletter.log 2>&1
CRON

echo "==> Guardián de cuota cada hora (medidores + avisos en el panel)"
mkdir -p /var/lib/ibaque
cat > /etc/cron.d/ibaque-guardian <<'CRON'
7 * * * * root bash /opt/ibaque-infra/deploy/guardian.sh >> /var/log/ibaque-guardian.log 2>&1
CRON
chmod 755 deploy/*.sh

echo "==> Primer despliegue"
if grep -q "DB_PASSWORD=CAMBIA_ESTO" .env; then
  echo "    -> .env todavía sin ajustar; omite el primer despliegue."
  echo "    -> Edita $DIR/.env y ejecuta: bash deploy/deploy.sh"
else
  bash deploy/deploy.sh
fi

cat <<'MENSAJE'

Provision completada. Pasos siguientes:
 1. DNS: registros A  api.ibaque.org  y  panel.ibaque.org  -> IP de este servidor.
 2. Edita /opt/ibaque-infra/.env (DOMINIO_API, DOMINIO_PANEL, ALLOWED_ORIGINS,
    BLOG_URL, API_URL, SMTP_*).
 3. bash /opt/ibaque-infra/deploy/deploy.sh
 4. Crea el admin inicial (runbook §9) y activa el workflow de despliegue.
 5. Módulos futuros: añadir su origen a ALLOWED_ORIGINS y su bloque en Caddy.
MENSAJE
