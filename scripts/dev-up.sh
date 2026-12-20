#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

node scripts/init-env.mjs

set -a
source .env
set +a

docker compose --env-file .env -f infra/docker/docker-compose.yml up -d postgres keycloak

echo "Waiting for PostgreSQL..."
for _ in $(seq 1 60); do
  if docker compose --env-file .env -f infra/docker/docker-compose.yml exec -T postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

docker compose --env-file .env -f infra/docker/docker-compose.yml exec -T postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null

echo "Waiting for Keycloak..."
for _ in $(seq 1 90); do
  if curl -fsS http://localhost:8080/realms/orbe/.well-known/openid-configuration >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
curl -fsS http://localhost:8080/realms/orbe/.well-known/openid-configuration >/dev/null

echo "Applying PostgreSQL foundation migration..."
pnpm db:migrate

echo "Provisioning local Keycloak user and ORBE demo tenant..."
node scripts/bootstrap-dev.mjs

echo "Infrastructure is ready. Start applications with: pnpm dev"
