#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

echo "==> Actualizando repositorio..."
git pull --ff-only origin main

echo "==> Construyendo y levantando contenedor en producción..."
docker compose -f docker-compose.prod.yml up -d --build

echo "==> Verificando estado del servicio..."
sleep 2
curl -fsS http://127.0.0.1:${APP_PORT:-3085}/api/health
echo ""
echo "==> Despliegue completado correctamente."
