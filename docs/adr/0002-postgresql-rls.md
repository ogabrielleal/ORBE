# ADR-0002: PostgreSQL shared-schema tenancy with RLS

- Status: Accepted
- Date: 2026-12-04
- Owners: Technology and Security

## Context

One ORBE instance must serve multiple accounting-office partners without exposing one partner's records to another.

## Decision

Use PostgreSQL with a shared schema and `tenant_id` on every tenant-scoped business table. Enable and FORCE Row-Level Security. Use composite foreign keys for tenant-owned relationships. The API validates the authenticated user's active membership and sets `app.user_id` and `app.tenant_id` transaction-locally with `set_config(..., true)`. Each tenant RLS policy also checks active membership through `core.has_active_tenant_membership()`.

## Consequences

- Strong database-level defense in depth.
- Every tenant-scoped query must run inside `TenantDatabaseService` transaction context.
- Runtime role is not table owner and has no `BYPASSRLS`.
- Automated negative tests must attempt cross-tenant reads, writes, updates, deletes and exports.
- Global identity tables are not exposed through broad list endpoints.
