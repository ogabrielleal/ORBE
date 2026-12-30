import { env } from '../config/env.js';
import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../database/database.constants.js';
import { TenantDatabaseService } from '../database/tenant-database.service.js';

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  status: string;
}

@Injectable()
export class IdentityService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly tenantDatabase: TenantDatabaseService
  ) {}

  async findActiveUserBySubject(subject: string): Promise<UserRow | null> {
    const result = await this.pool.query<UserRow>(
      `SELECT id, email, full_name, status
         FROM core.resolve_identity($1)
        WHERE status = 'active'
        LIMIT 1`,
      [subject]
    );
    return result.rows[0] ?? null;
  }

  async provisionVerifiedIdentity(subject:string,email:string,fullName:string):Promise<UserRow|null> {
    const result=await this.pool.query<UserRow>(`SELECT * FROM core.provision_identity($1,$2,$3)`,[subject,email,fullName]);
    return result.rows[0]??null;
  }

  async listMemberships(userId: string) {
    return this.tenantDatabase.withUserContext(userId, async () => {
      // A new office should not displace an existing membership on first login.
      const result = await this.tenantDatabase.query<{
        tenant_id: string;
        slug: string;
        legal_name: string;
        status: 'active' | 'invited' | 'suspended' | 'revoked';
        client: boolean;
      }>(
        `SELECT m.tenant_id, t.slug, t.legal_name, m.status, core.is_portal_client(m.tenant_id) AS client
           FROM core.tenant_memberships m
           JOIN core.tenants t ON t.id = m.tenant_id
          WHERE m.user_id = $1
            AND m.status = 'active' AND t.status = 'active'
            AND t.deployment_mode = $2 AND ($3::uuid IS NULL OR t.id=$3)
            AND core.has_active_tenant_membership(m.tenant_id)
          ORDER BY m.joined_at ASC NULLS LAST, t.legal_name, m.tenant_id`,
        [userId, env.ORBE_DEPLOYMENT_MODE, env.ORBE_DEPLOYMENT_MODE==='dedicated' ? env.ORBE_ALLOWED_TENANT_ID : null]
      );
      return result.rows.map((row) => ({
        tenantId: row.tenant_id,
        slug: row.slug,
        legalName: row.legal_name,
        status: row.status,
        client: row.client
      }));
    });
  }
}
