#!/usr/bin/env bash
# Despliegue en el servidor (Fase 5): actualiza el repo, compila las imágenes,
# aplica las migraciones de la base de datos y levanta el stack.
#   bash /opt/ibaque-infra/deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "ERROR: falta .env (copia .env.example y ajusta los valores)"; exit 1; }

echo "==> git pull"
git pull --ff-only

echo "==> docker compose build"
docker compose build

echo "==> base de datos + migraciones"
docker compose up -d db
docker compose run --rm api npm run db:migrate

echo "==> levantando servicios"
docker compose up -d

echo "==> estado"
docker compose ps
