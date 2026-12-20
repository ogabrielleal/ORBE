import { Injectable } from '@nestjs/common';
import { TenantDatabaseService } from '../database/tenant-database.service.js';

@Injectable()
export class TenantsService {
  constructor(private readonly tenantDatabase: TenantDatabaseService) {}

  async getCurrent() {
    const result = await this.tenantDatabase.query<{
      id: string;
      slug: string;
      legal_name: string;
      trade_name: string | null;
      deployment_mode: 'shared' | 'dedicated';
      status: string;
    }>(
      `SELECT id, slug, legal_name, trade_name, deployment_mode, status
         FROM core.tenants
        WHERE id = $1
        LIMIT 1`,
      [this.tenantDatabase.currentTenantId()]
    );
    return result.rows[0] ?? null;
  }

  async getSummary() {
    const result = await this.tenantDatabase.query<{
      client_accounts: string;
      establishments: string;
      active_contracts: string;
    }>(
      `SELECT
         (SELECT count(*) FROM crm.client_accounts WHERE status = 'active')::text AS client_accounts,
         (SELECT count(*) FROM core.establishments WHERE status = 'active')::text AS establishments,
         (SELECT count(*) FROM core.contracts WHERE status = 'active')::text AS active_contracts`
    );
    const row = result.rows[0]!;
    return {
      clientAccounts: Number(row.client_accounts),
      establishments: Number(row.establishments),
      activeContracts: Number(row.active_contracts)
    };
  }
}
