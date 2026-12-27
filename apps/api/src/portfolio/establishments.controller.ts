import { Delete, ParseUUIDPipe, Body, Controller, Get, Post, Patch, Param } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { CreateEstablishmentDto } from './dto/create-establishment.dto.js';
import { EstablishmentsService } from './establishments.service.js';

@Controller('tenants/current/establishments')
export class EstablishmentsController {
  constructor(private readonly establishmentsService: EstablishmentsService) {}

  @Get()
  @RequirePermissions('portfolio.read')
  list() {
    return this.establishmentsService.list();
  }

  @Patch(':id')
  @RequirePermissions('portfolio.write')
  update(@Param('id') id:string,@Body() body:Record<string,unknown>) { return this.establishmentsService.update(id,body); }

  @Delete(':id')
  @RequirePermissions('portfolio.delete')
  remove(@Param('id', ParseUUIDPipe) id:string){return this.establishmentsService.remove(id);}

  @Post()
  @RequirePermissions('portfolio.write')
  create(@Body() body: CreateEstablishmentDto) {
    return this.establishmentsService.create(body);
  }
}
