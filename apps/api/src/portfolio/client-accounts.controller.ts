import { Delete, ParseUUIDPipe, Body, Controller, Get, Post, Query, Patch, Param } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { CreateClientAccountDto } from './dto/create-client-account.dto.js';
import { ClientAccountsService } from './client-accounts.service.js';

@Controller('tenants/current/client-accounts')
export class ClientAccountsController {
  constructor(private readonly clientAccountsService: ClientAccountsService) {}

  @Get()
  @RequirePermissions('portfolio.read')
  list(@Query('limit') limit?: string) {
    return this.clientAccountsService.list(limit ? Number(limit) : 50);
  }

  @Patch(':id')
  @RequirePermissions('portfolio.write')
  update(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.clientAccountsService.update(id,body); }

  @Delete(':id')
  @RequirePermissions('portfolio.delete')
  remove(@Param('id', ParseUUIDPipe) id:string){return this.clientAccountsService.remove(id);}

  @Post()
  @RequirePermissions('portfolio.write')
  create(@Body() body: CreateClientAccountDto) {
    return this.clientAccountsService.create(body);
  }
}
