# ORBE P2 — Integration workers, outbox, backup and restore

## 1. Worker process

Run the API and worker as separate processes:

```bash
pnpm dev:api
pnpm worker:dev
```

In production, run `node apps/api/dist/main.js` for the API and `node apps/api/dist/worker.js` with `ORBE_PROCESS_ROLE=worker` for workers. The worker process hosts notification delivery, BI reports, SaaS billing cycles and the integration/outbox dispatcher. Do not run multiple API instances with `ORBE_PROCESS_ROLE=all` unless an operator intentionally wants embedded workers.

The integration worker claims rows with PostgreSQL `FOR UPDATE SKIP LOCKED`, leases, retry windows and dead-letter handling. Expired `processing`, `sending` and `running` leases are reclaimed. Exhausted jobs are moved to `dead_letter` and remain inspectable; they are never silently deleted.

## 2. Outbox and webhook dispatch

- `management.platform_outbox` dispatches platform events. Internal events for integration runs, notifications and BI are acknowledged only after the corresponding durable record exists. Employee offboarding events revoke Keycloak sessions through the Admin REST API.
- `integration.outbox_events` dispatches tenant events to active webhook endpoints subscribed to the event type. Endpoints may be tenant-scoped or global.
- `integration.webhook_deliveries` snapshots the event payload at dispatch time and stores response status, attempts and delivery errors.
- `integration.runs` is executed by provider adapters. The first executable adapter is `webhook.generic`; accounting, payroll, fiscal and banking providers remain `planned` until their vendor-specific adapters are implemented and homologated.

Webhook URLs must use HTTPS and an exact hostname in `ORBE_OUTBOUND_ALLOWED_HOSTS`. DNS results resolving to private/reserved addresses are rejected, redirects are disabled, and outbound egress firewall rules should independently restrict the worker network. This allowlist is not a substitute for network-level egress controls.

Secret values are not stored in connector JSON. A `secret_reference` such as `FINANCE_MAIN` resolves from `ORBE_INTEGRATION_SECRET_FINANCE_MAIN` for integration connections or `ORBE_WEBHOOK_SECRET_FINANCE_MAIN` for webhook endpoints. Use a deployment secret manager to inject these variables. Never put secret values in `config`, payloads or logs.

For `webhook.generic`, connection `config` must contain `endpoint`, and the connection must have a `secret_reference`. The provider is marked `available` by migration 015. Configure the endpoint hostname in `ORBE_OUTBOUND_ALLOWED_HOSTS` before activating the connection.

### Keycloak offboarding adapter

Configure:

- `ORBE_KEYCLOAK_ADMIN_URL`: Keycloak base URL (no realm path).
- `ORBE_KEYCLOAK_ADMIN_REALM`: realm used to obtain the service-account token (normally `master`).
- `ORBE_KEYCLOAK_ADMIN_CLIENT_ID` and `ORBE_KEYCLOAK_ADMIN_CLIENT_SECRET`.
- `ORBE_KEYCLOAK_TARGET_REALM`: ORBE realm whose user sessions are revoked.

The confidential client service account needs the minimum Keycloak realm-management permission required to manage users and revoke sessions in the target realm. In production, the URL must use HTTPS. Failed revocations are retried and ultimately moved to dead-letter for review.

## 3. Encrypted backup

`pnpm backup:create` creates a bundle containing:

- PostgreSQL custom-format dump of `orbe`;
- PostgreSQL custom-format dump of `keycloak`;
- PostgreSQL global roles export;
- local document storage archive or S3-compatible object snapshot;
- checksummed manifest;
- AES-256-GCM encrypted bundle.

The backup script then restores both databases into temporary verification databases and validates the migration ledger and Keycloak realm table. Only after deep restore verification does it record the job as `verified` in `itsm.backup_jobs`. If `ORBE_BACKUP_REMOTE_S3_BUCKET` is configured, the encrypted bundle is also copied to that bucket; configure bucket versioning and lifecycle retention separately.

Required configuration:

- `ORBE_BACKUP_ENCRYPTION_KEY`: canonical base64 encoding of 32 random bytes. `pnpm env:init` generates one for local development. In production, inject it from a secret manager and keep a separate recovery copy. Loss of this key makes encrypted backups unrecoverable.
- `ORBE_BACKUP_DIR`: local backup destination; default `backups/`.
- `ORBE_BACKUP_RETENTION_DAYS`: local retention window.
- `ORBE_BACKUP_REMOTE_S3_BUCKET` and `ORBE_BACKUP_REMOTE_S3_PREFIX`: optional offsite copy target for the encrypted archive. The same S3 credentials and endpoint are used; configure bucket versioning, lifecycle and access separation at the storage provider.

For production, pause write traffic or use a documented maintenance window while the database and object-store snapshot are taken. The script requires the operator attestation `ORBE_BACKUP_QUIESCE_CONFIRMED=YES` when `NODE_ENV=production`. For local storage, `ORBE_DOCUMENT_STORAGE_PATH` is archived. For S3 storage, the bucket is synchronized to a staging directory and included in the encrypted bundle. Cross-system consistency requires write quiescence or an object-store versioned snapshot.

Commands:

```bash
pnpm backup:create
pnpm backup:verify -- backups/orbe-backup-YYYY-MM-DDTHH-MM-SS-sssZ.tar.gz.enc
```

`backup:create` performs deep restore verification automatically. The standalone verify command also performs deep restore verification when `--deep` is supplied; without it, it checks encryption, archive structure and checksums.

Production backup command (after pausing writes):

```bash
ORBE_BACKUP_QUIESCE_CONFIRMED=YES pnpm backup:create
```

If the encrypted bundle is stored offsite, download it before restore, for example with `aws s3 cp s3://<bucket>/<prefix>/<backup-file> backups/`.

## 4. Restore procedure

1. Stop API, worker and Keycloak processes and prevent new writes. Keycloak must be stopped because its database is restored and renamed.
2. Confirm the target `.env`, storage bucket and backup encryption key.
3. Run the restore with explicit destructive confirmation:

```bash
ORBE_RESTORE_CONFIRM=YES pnpm backup:restore -- backups/orbe-backup-....tar.gz.enc
```

PowerShell:

```powershell
$env:ORBE_RESTORE_CONFIRM = 'YES'
pnpm backup:restore -- backups/orbe-backup-....tar.gz.enc
```

The restore script first runs deep verification and restores into temporary databases. It checks the migration ledger and Keycloak realm table before promoting the databases. Existing databases are preserved under timestamped `orbe_before_restore_*` and `keycloak_before_restore_*` names. Local document storage is swapped atomically and the prior directory is preserved with `.pre-restore-*`. S3 restore is additive and does not delete objects absent from the backup.

`ORBE_RESTORE_GLOBALS=1` restores the archived global roles and must only be used on a fresh PostgreSQL cluster where those roles do not already exist. On an existing cluster, keep it unset; the ORBE and Keycloak roles should already be provisioned.

After restore, review API and worker logs, verify Keycloak readiness, check document access, and run the SQL smoke suite before re-opening writes. Do not delete the timestamped pre-restore databases or storage directory until acceptance is complete.

## 5. Operational acceptance and limitations

- The implemented backup/restore executor currently targets the PostgreSQL and MinIO services in `infra/docker/docker-compose.yml`.
- Production deployment with externally managed PostgreSQL still requires an equivalent privileged backup/restore executor or provider-native snapshot integration. The local Compose scripts are not a managed-database backup service.
- Vendor-specific ERP, payroll, fiscal and banking adapters remain separate implementation work. The outbox and webhook dispatch framework is executable, but it does not make every provider code a supported connector.
- Run periodic restore drills. A successful backup command alone is not proof of recoverability.
