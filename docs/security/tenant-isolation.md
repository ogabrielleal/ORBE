# Tenant Isolation and Database Security

## Mandatory request path

- Verify the Keycloak access token (RS256, exact issuer, `orbe-api` audience, expiry).
- Resolve the verified `sub` to one active `core.users` record.
- Require `X-Tenant-Id` on tenant-scoped endpoints.
- In dedicated mode, compare the header to `ORBE_ALLOWED_TENANT_ID`.
- Begin a database transaction.
- Enforce endpoint permissions from `membership_roles` / `role_permissions` after tenant context is active.
- Set `app.user_id` transaction-locally.
- Check an active row in `core.tenant_memberships` under the membership self-read policy.
- Set `app.tenant_id` transaction-locally.
- Execute all tenant queries on the same transaction-bound client.
- Commit or rollback and release the client.

## Database role separation

- `postgres`: local infrastructure/bootstrap administrator only.
- `orbe_owner`: NOLOGIN table/schema owner and migration role.
- `orbe_app`: runtime login role; no ownership, superuser or BYPASSRLS.
- Keycloak uses a separate database and login role.

## Rules

1. Never trust a tenant ID from a browser without checking membership.
2. Never run tenant queries using the raw pool outside `TenantDatabaseService`.
3. Every tenant-scoped table has `tenant_id NOT NULL`, RLS ENABLE/FORCE and a policy that checks both the selected tenant and active membership.
4. Use composite foreign keys to prevent cross-tenant references. RLS policies call `core.has_active_tenant_membership()` so a tenant UUID alone is insufficient.
5. Do not log access tokens, passwords, private keys or sensitive payroll content.
6. Do not expose `core.users` as a general-purpose directory endpoint.
7. Support access must be time-bound, approved, justified and audited.
8. Test cross-tenant read/write/export attempts before production.
9. Keep role assignments tenant-scoped; a membership alone does not grant every business permission.

## Client people

A person with only the `portal-client` role is restricted by a second layer of policies (migration 034) to the establishments and sectors released to them. Office tables are closed by default. A table created later must repeat the closed-policy block. `pnpm test:portal` reads every tenant table as four client people and fails on any row of another company or sector.

## RLS smoke test plan

Create two tenants, two users and one membership per tenant. Authenticate each user and test:

- Tenant A cannot list tenant B client accounts or establishments.
- Tenant A cannot fetch a known tenant B row by UUID.
- Tenant A cannot insert a row using tenant B's establishment/account ID.
- Tenant A cannot update or delete tenant B rows.
- Tenant A cannot download tenant B document metadata or object keys.
- A user with no active membership is rejected before business queries run.
- A dedicated instance rejects every tenant except its configured tenant ID.

The tests must run using `orbe_app`, not the PostgreSQL superuser or migration owner.
