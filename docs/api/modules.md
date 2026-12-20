# API de módulos

- `GET /api/v1/modules`: catálogo dos 24 módulos tenant-facing (o módulo H é global e administrativo, disponível em `/saas`).
- `GET /api/v1/modules/:module/:resource?limit=50`: lista registros flexíveis do tenant atual.
- `POST /api/v1/modules/:module/:resource`: cria registro flexível.

Requer token OIDC, tenant selecionado e `modules.read` ou `modules.write`. Os nomes module/resource são verificados contra `registry.ts`. Payload JSON é um registro auxiliar; entidades reguladas ou de alto valor devem possuir endpoints e tabelas de domínio normalizadas antes da produção.

## Foundation & Administration v0.3 endpoints

All tenant-scoped endpoints below require a valid OIDC bearer token, `X-Tenant-Id`, active membership and the permission code documented by the controller.

### Platform administration (global; platform-admin only)
- `GET /admin/platform/tenants`
- `POST /admin/platform/tenants`
- `PATCH /admin/platform/tenants/:id`
- `PATCH /admin/platform/tenants/:id/status`
- `PATCH /admin/platform/tenants/:id/limits`
- `POST /admin/platform/support-grants`
- `POST /admin/platform/support-grants/:id/revoke`

### Identity and memberships
- `GET /tenants/current/memberships`
- `GET /tenants/current/memberships/invitations`
- `POST /tenants/current/memberships/invitations`
- `POST /tenants/current/memberships/invitations/:id/revoke`
- `POST /tenants/current/memberships/roles`
- `POST /tenants/current/memberships/:userId/roles/revoke`
- `POST /identity/invitations/accept` (authenticated, no tenant header; token includes tenant scope)

### CRM
- `GET/POST /tenants/current/crm/leads`
- `PATCH /tenants/current/crm/leads/:id`
- `GET/POST /tenants/current/crm/leads/:id/contacts`
- `PATCH /tenants/current/crm/contacts/:id`
- `GET/POST /tenants/current/crm/opportunities`
- `PATCH /tenants/current/crm/opportunities/:id`
- `POST /tenants/current/crm/opportunities/:id/convert`
- `GET/POST /tenants/current/crm/activities`
- `POST /tenants/current/crm/activities/:id/complete`
- `GET/POST /tenants/current/crm/diagnostics`
- `GET/POST /tenants/current/crm/proposals`
- `PATCH /tenants/current/crm/proposals/:id`

### Contracts and catalog
- `GET /tenants/current/services`
- `GET/POST /tenants/current/contracts`
- `PATCH /tenants/current/contracts/:id`
- `GET/POST /tenants/current/contracts/:id/services`
- `GET/POST /tenants/current/contracts/:id/establishments`

### Onboarding
- `GET/POST /tenants/current/onboarding/projects`
- `PATCH /tenants/current/onboarding/projects/:id`
- `GET /tenants/current/onboarding/projects/:id/checklist`
- `PATCH /tenants/current/onboarding/checklist/:id`
- `POST /tenants/current/onboarding/projects/:id/migration-batches`
- `PATCH /tenants/current/onboarding/migration-batches/:id`
- `POST /tenants/current/onboarding/projects/:id/go-live`
- `POST /tenants/current/onboarding/go-live-approvals/:id/decision`

### Tenant settings and portfolio
- `GET/PATCH /tenants/current/settings`
- `GET/POST /tenants/current/client-accounts`
- `PATCH /tenants/current/client-accounts/:id`
- `GET/POST /tenants/current/establishments`
- `PATCH /tenants/current/establishments/:id`
- `GET/PUT /tenants/current/establishments/:id/tax-profile`
- `GET/PUT /tenants/current/establishments/:id/accounting-profile`
- `GET/PUT /tenants/current/establishments/:id/payroll-profile`
