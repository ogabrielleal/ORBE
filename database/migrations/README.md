# Database migrations

Migrations are applied in lexical order by the migration runner and recorded in the migration ledger in the same transaction as the migration.

Latest migration in ORBE ERP 0.20.0: `017_official_connectors_credentials_pva.sql`.

Migration 017 adds:
- Tenant-isolated encrypted certificate metadata and revocation status.
- Certificate-bound procurations and approval metadata.
- Per-provider government connector configurations and test-before-activation state.
- XSD validation runs with schema-package and document hashes.
- PVA validation evidence for EFD, ECD and ECF.
- Additional official submission system codes and version-aware uniqueness by tenant/source/package/environment.
- RLS/FORCE RLS and permissions for official integration resources.

Do not edit an already applied migration. Create a new numbered migration for subsequent changes.
