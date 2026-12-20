# Database migrations

Migrations are applied in lexical order by the migration runner and recorded in the migration ledger in the same transaction as the migration.

The latest migration, `019_collective_agreement_approval.sql`, permits the initial independent approval while protecting the approved terms.

Migration `018_submission_key_and_sla.sql`. It corrects the legacy submission
constraint name truncated by PostgreSQL and aligns the SLA monitor with the
existing tables. It retains the admin check, advisory lock and tenant boundaries.

Migration 017 adds:
- Tenant-isolated encrypted certificate metadata and revocation status.
- Certificate-bound procurations and approval metadata.
- Per-provider government connector configurations and test-before-activation state.
- XSD validation runs with schema-package and document hashes.
- PVA validation evidence for EFD, ECD and ECF.
- Additional official submission system codes and version-aware uniqueness by tenant/source/package/environment.
- RLS/FORCE RLS and permissions for official integration resources.

Do not edit an already applied migration. Create a new numbered migration for subsequent changes.
