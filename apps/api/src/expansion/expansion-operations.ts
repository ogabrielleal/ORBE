import { NotFoundException } from '@nestjs/common';
import type { TenantDatabaseService } from '../database/tenant-database.service.js';

export abstract class ExpansionOperations {
  constructor(protected readonly db: TenantDatabaseService) {}

  protected tenant(): string { return this.db.currentTenantId(); }

  protected async audit(userId: string, action: string, entityType: string, entityId: string, details: Record<string, unknown> = {}) {
    await this.db.query(`INSERT INTO audit.events(tenant_id,actor_user_id,action_code,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5,$6::jsonb)`, [this.tenant(), userId, action, entityType, entityId, JSON.stringify(details)]);
  }

  protected async emit(eventType: string, aggregateType: string, aggregateId: string, payload: Record<string, unknown>) {
    await this.db.query(`INSERT INTO integration.outbox_events(tenant_id,event_type,aggregate_type,aggregate_id,payload) VALUES($1,$2,$3,$4,$5::jsonb)`, [this.tenant(), eventType, aggregateType, aggregateId, JSON.stringify(payload)]);
  }

  protected async assertDocument(id: string) {
    const r = await this.db.query(`SELECT id FROM docs.documents WHERE tenant_id=$1 AND id=$2 AND status='active' AND scan_status='clean' FOR SHARE`, [this.tenant(), id]);
    if (!r.rowCount) throw new NotFoundException('Documento indisponível. Confira se está ativo e aprovado pelo antivírus no GED deste escritório.');
  }
}
