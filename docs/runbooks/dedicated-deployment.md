# Dedicated Deployment Runbook (Foundation Guidance)

A dedicated tenant must use the same application image/version as the shared service, but its own data and operational boundary.

Required configuration:

- `ORBE_DEPLOYMENT_MODE=dedicated`
- `ORBE_ALLOWED_TENANT_ID=<the assigned tenant UUID>`
- Dedicated PostgreSQL database and credentials.
- Dedicated Keycloak realm/clients or an explicitly approved identity isolation design.
- Dedicated object storage bucket/service and encryption keys.
- Independent backup, restore, monitoring and incident procedures.
- TLS termination, trusted hostnames and secure secret management.

The API rejects a request whose `X-Tenant-Id` differs from `ORBE_ALLOWED_TENANT_ID` and checks that the tenant record is marked `deployment_mode=dedicated`. The local demo seed uses the fixed UUID `00000000-0000-4000-8000-000000000001`; set that value in `ORBE_ALLOWED_TENANT_ID` only when using that demo seed in a dedicated test instance.

Foundation 0.1 does not yet implement the central tenant-to-deployment router. Provisioning and DNS/routing for a dedicated tenant are manual until a control-plane module is approved.
