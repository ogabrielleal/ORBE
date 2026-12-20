import { Body, Controller, Param, Put, Get } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { PortfolioAdminService } from './portfolio-admin.service.js';
@Controller('tenants/current/establishments')
export class ProfilesController {
  constructor(private readonly service:PortfolioAdminService){}
  @Get(':id/tax-profile') @RequirePermissions('portfolio.read') getTax(@Param('id') id:string){return this.service.getTaxProfile(id);}
  @Get(':id/accounting-profile') @RequirePermissions('portfolio.read') getAccounting(@Param('id') id:string){return this.service.getAccountingProfile(id);}
  @Get(':id/payroll-profile') @RequirePermissions('portfolio.read') getPayroll(@Param('id') id:string){return this.service.getPayrollProfile(id);}
  @Put(':id/tax-profile') @RequirePermissions('portfolio.write') tax(@Param('id') id:string,@Body() body:Record<string,unknown>){return this.service.saveTaxProfile(id,body);}
  @Put(':id/accounting-profile') @RequirePermissions('portfolio.write') accounting(@Param('id') id:string,@Body() body:Record<string,unknown>){return this.service.saveAccountingProfile(id,body);}
  @Put(':id/payroll-profile') @RequirePermissions('portfolio.write') payroll(@Param('id') id:string,@Body() body:Record<string,unknown>){return this.service.savePayrollProfile(id,body);}
}
