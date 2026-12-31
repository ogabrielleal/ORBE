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

Migrations 029 to 033 add:
- 029: API, query and screen times, service status and alerts, without personal data.
- 030: official laws, their versions, review and full-text search.
- 031: cost and result of each AI call, and the cache of answers per tenant.
- 032: reading policy of the public law passages, so that the search can use its index.
- 033: city of a municipal law, which only answers a question that names that city.

Migration 034 adds the client portal (schema `portal`): companies and sectors released to each client person, requests, files, news, events and the candidate link. It also closes every office table to client people. **A later table with office data must repeat its closed-policy block**, otherwise a client could read it. It corrects `core.accept_tenant_invitation`, which failed for every invitation.

Migration 035 adds the e-mail notices of the portal: the choice of each office (off by default, closed to client people) and the mark that keeps a notice from entering two e-mails. Migration 036 adds a separate choice for the team of the office, also off. Migration 037 adds the sectors each person of the team is told about; no row means every sector.

Do not edit an already applied migration. Create a new numbered migration for subsequent changes.
