# ORBE ERP - Architecture Overview

## Product shape

ORBE ERP is a B2B operational platform for accounting offices. The contracting accounting office is a tenant. The tenant owns its client accounts and establishments/CNPJs. Internal ORBE users may have memberships in more than one tenant, but every request must select and validate one active membership.

## Runtime topology

```text
Partner browser / ORBE team browser
              |
              v
     Next.js 16 + React 19
              |
       OIDC access token
              |
              v
       NestJS 12 REST API
        |       |       |
        |       |       +--> Keycloak JWKS (signature / issuer / audience)
        |       |
        |       +----------> PostgreSQL 19 (RLS + relational constraints)
        |
        +------------------> Tenant-aware application modules
```

The first release is a modular monolith. Fiscal, Accounting, Payroll, Workflow, Documents, CRM, Contracts and Finance are business modules in one API process, not independent microservices.

## Hybrid deployment

The codebase supports two runtime modes:

- `shared`: one deployment and database serve multiple tenants using `tenant_id` and PostgreSQL RLS.
- `dedicated`: one deployment is pinned to one tenant using `ORBE_ALLOWED_TENANT_ID`, with its own database and identity/storage services in a production installation.

The first development instance runs in `shared` mode. A central control-plane registry that automatically routes tenants to shared or dedicated data planes is intentionally deferred. Until that phase is implemented, dedicated environments are provisioned as separate deployments.

## Identity and tenant context

1. Keycloak authenticates the user using Authorization Code + PKCE.
2. The API validates signature, issuer, audience, expiry and allowed algorithm using the realm JWKS.
3. The API maps the OIDC `sub` claim to `core.users.id`.
4. The request sends `X-Tenant-Id`; the API never trusts it without checking membership.
5. The API opens one PostgreSQL transaction, sets `app.user_id` using transaction-local `set_config`, and checks `core.tenant_memberships`.
6. After membership validation, it sets `app.tenant_id` and runs the controller/service work inside that same transaction.
7. PostgreSQL RLS re-checks active membership inside each tenant policy, and composite foreign keys provide a second isolation boundary.

The `orbe_app` role must never own tenant tables, be a superuser or have `BYPASSRLS`.

## Persistence

PostgreSQL is the source of truth for transactional and relational data. Files are not stored as database BLOBs. The later GED module will store metadata, hash, version and tenant linkage in PostgreSQL and binary objects in SeaweedFS or another S3-compatible object store.

## Integration approach

- REST for synchronous commands and queries.
- Transactional outbox + RabbitMQ for asynchronous events and long-running integrations.
- Idempotency keys for repeatable commands.
- Bounded retries and dead-letter handling for failed integrations.
- Adapters isolate ORBE domain models from third-party ERP payload formats.

RabbitMQ, Valkey, SeaweedFS and Superset are intentionally not started in the foundation compose file. They are added when the relevant module is implemented.
