# ADR-0003: Hybrid deployment capability

- Status: Accepted
- Date: 2026-12-04
- Owners: Product and Technology

## Context

ORBE needs a low-cost shared SaaS operating model while retaining the option to sell dedicated environments to larger or regulated partners.

## Decision

The same application code supports `shared` and `dedicated` deployment modes. Shared mode accepts any tenant with an active membership. Dedicated mode additionally requires `ORBE_ALLOWED_TENANT_ID` and rejects requests for other tenants. Dedicated production environments use isolated PostgreSQL, Keycloak, object storage, secrets and backups.

## Deferred

A central control-plane service that automatically maps a tenant to a shared or dedicated data plane is not part of Foundation 0.1. Until implemented, dedicated deployments are provisioned separately and manually.
