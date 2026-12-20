# Production deployment profiles

These files are configuration templates, not ready-to-run production compose files. Replace all example domains and secrets. Store secrets in a secret manager, not in Git.

## Shared profile

- One API/web deployment serves multiple partner tenants.
- PostgreSQL uses shared schema tenancy with RLS.
- `ORBE_DEPLOYMENT_MODE=shared`.
- Each partner is isolated by `tenant_id`, membership validation and database policies.
- Use a managed PostgreSQL service or a separately operated HA database in production.

## Dedicated profile

- Deploy the same version of the API and web application for one partner.
- Use an isolated database, Keycloak deployment/realm, object storage, backup and secrets.
- `ORBE_DEPLOYMENT_MODE=dedicated`.
- Set `ORBE_ALLOWED_TENANT_ID` to the assigned tenant UUID.
- Mark the tenant row `deployment_mode='dedicated'` during provisioning.
- The API rejects any `X-Tenant-Id` other than the configured tenant and checks the tenant deployment mode during membership validation.

## Production hardening checklist

- TLS at the reverse proxy/load balancer; HSTS and secure cookies where applicable.
- Keycloak production mode (`start`, not `start-dev`) with a dedicated PostgreSQL database.
- Separate DB roles; `orbe_app` is not owner, superuser or BYPASSRLS.
- Secret manager for DB passwords, signing keys, object storage keys and SMTP credentials.
- MFA for privileged users; rate limits and brute-force protection in Keycloak.
- External backups, point-in-time recovery and tested restoration.
- Object storage encryption, retention, versioning and lifecycle policies.
- Centralized logs, metrics, traces and security alerts.
- Cross-tenant negative tests and penetration testing before real partner data.
- Privacy, retention, data processing and incident-response agreements approved.

The central control-plane router for automatic shared/dedicated tenant placement is not implemented in Foundation 0.1. Dedicated provisioning and routing remain a controlled manual operation.
