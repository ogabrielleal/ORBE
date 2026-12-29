import { MemberAccess } from '../common/decorators/skip-tenant.decorator.js';
import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { MODULES, MODULE_BY_SLUG } from './registry.js';
import { ModulesService } from './modules.service.js';

@Controller('modules')
export class ModulesController {
  constructor(private readonly service:ModulesService){}
  @Get() @MemberAccess() list(){return MODULES.filter((module)=>!module.adminOnly);}
  @Get(':module/:resource') @RequirePermissions('modules.read')
  listRecords(@Param('module') m:string,@Param('resource') r:string,@Query('limit') l:string,@Query('cursor') c:string,@Req() req:AuthenticatedRequest){this.assertResource(m,r);return this.service.list(req,m,r,Number(l||50),c);}
  @Get(':module/:resource/:id') @RequirePermissions('modules.read')
  get(@Param('module') m:string,@Param('resource') r:string,@Param('id') id:string,@Req() req:AuthenticatedRequest){this.assertResource(m,r);return this.service.get(req,m,r,id);}
  @Post(':module/:resource') @RequirePermissions('modules.write')
  create(@Param('module') m:string,@Param('resource') r:string,@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest){this.assertResource(m,r);return this.service.create(req,m,r,body);}
  @Patch(':module/:resource/:id') @RequirePermissions('modules.write')
  update(@Param('module') m:string,@Param('resource') r:string,@Param('id') id:string,@Body() body:Record<string,unknown>,@Req() req:AuthenticatedRequest){this.assertResource(m,r);return this.service.update(req,m,r,id,body);}
  @Delete(':module/:resource/:id') @RequirePermissions('modules.delete')
  remove(@Param('module') m:string,@Param('resource') r:string,@Param('id') id:string,@Req() req:AuthenticatedRequest){this.assertResource(m,r);return this.service.remove(req,m,r,id);}
  private assertResource(m:string,r:string){const domainBacked=new Set(['platform','identity','crm','contracts','onboarding','portfolio','portal','documents','workflow','fiscal','accounting','payroll','corporate','support','quality','finance','hr','itsm','integrations','bi','knowledge','notifications','bpo-finance','special-services','saas-billing']);if(domainBacked.has(m))throw new BadRequestException('Este domínio possui API e tabelas próprias. Utilize as rotas especializadas; o CRUD genérico é desabilitado para evitar duplicidade.');const def=MODULE_BY_SLUG.get(m);if(!def||!def.resources.includes(r))throw new BadRequestException('Módulo ou recurso não registrado.');}
}
