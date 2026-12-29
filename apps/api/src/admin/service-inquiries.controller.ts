import { BadRequestException, Body, Controller, HttpException, HttpStatus, Inject, Ip, Post } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { Public } from '../common/decorators/public.decorator.js';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import { DATABASE_POOL } from '../database/database.constants.js';

const inquiry=z.object({
  officeName:z.string().trim().min(2).max(140).regex(/^[^\x00-\x1f\x7f]+$/),
  email:z.string().trim().max(254).email(),
  departments:z.array(z.enum(['payroll','fiscal','accounting'])).min(1).max(3),
  companyCount:z.number().int().min(1).max(999999),
  contactRequested:z.literal(true)
}).strict();

@Controller('public/service-inquiries')
@SkipTenant('public')
export class ServiceInquiriesController {
  constructor(@Inject(DATABASE_POOL) private readonly pool:Pool){}
  private readonly recent=new Map<string,{until:number;count:number}>();

  @Public()
  @Post()
  async submit(@Body() body:unknown,@Ip() ip:string){
    const now=Date.now();
    for(const [key,value] of this.recent)if(value.until<=now)this.recent.delete(key);
    const window=this.recent.get(ip)??{until:now+600000,count:0};
    if(window.count>=6||this.recent.size>=10000)throw new HttpException('Muitas solicitações. Tente novamente em alguns minutos.',HttpStatus.TOO_MANY_REQUESTS);
    window.count++;
    this.recent.set(ip,window);
    const parsed=inquiry.safeParse(body);
    if(!parsed.success)throw new BadRequestException('Confira o escritório, o e-mail, a quantidade de empresas e os serviços escolhidos.');
    const {officeName,email,departments,companyCount}=parsed.data;
    const id=randomUUID();
    await this.pool.query(`INSERT INTO core.service_inquiries(id,office_name,email,departments,company_count)
      VALUES($1,$2,$3,$4,$5)`,[id,officeName,email,[...new Set(departments)],companyCount]);
    return {protocol:id};
  }
}
