# Local Development Runbook

1. Install Node 26 LTS, Corepack, pnpm 12.26.0 and Docker Compose.
2. Run `corepack enable` and `corepack prepare pnpm@12.26.0 --activate`.
3. Run `pnpm install`.
4. Run `pnpm env:init` to generate root `.env` and `apps/web/.env.local`.
5. Run `./scripts/dev-up.sh`.
6. Run `pnpm dev`.
7. Sign in with the demo user shown by `pnpm env:init`.
8. The local demo tenant is `orbe-demo`.

The compose stack starts PostgreSQL and Keycloak only. RabbitMQ, Valkey, SeaweedFS and Superset are introduced when their modules are implemented. The local Keycloak uses `start-dev`; never use this mode in production.

To stop containers without deleting data, run `./scripts/dev-down.sh`.
