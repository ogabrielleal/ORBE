import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { TenantDatabaseService } from '../database/tenant-database.service.js';
@Injectable()
export class InvitationAcceptanceService {
  constructor(private readonly db:TenantDatabaseService){}
  async accept(tenantId:string,token:string,userId:string){
    if(!/^[0-9a-f]{64}$/i.test(token) || !/^[0-9a-f-]{36}$/i.test(tenantId)) throw new BadRequestException('Token inválido.');
    const hash=createHash('sha256').update(token).digest('hex');
    return this.db.withUserContext(userId, async () => {
      try {
        const r=await this.db.query(`SELECT * FROM core.accept_tenant_invitation($1,$2,$3)`,[tenantId,hash,userId]);
        return {accepted:true,...r.rows[0]};
      } catch(e) {
        const code=typeof e==='object'&&e!==null&&'code' in e?(e as {code:string}).code:'';
        if(code==='P0002') throw new NotFoundException('Convite inválido, expirado ou já utilizado.');
        if(code==='42501') throw new ForbiddenException('O e-mail da identidade não corresponde ao convite.');
        throw e;
      }
    });
  }
}
