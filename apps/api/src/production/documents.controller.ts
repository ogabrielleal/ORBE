import { Patch, ParseUUIDPipe, Body, Controller, Get, Headers, Param, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { ProductionService } from './production.service.js';

@RequireFeatures('documents.storage')
@Controller('tenants/current/documents')
export class DocumentsController {
  constructor(private readonly service:ProductionService){}
  @Get() @RequirePermissions('documents.read') list(@Query('limit') limit?:string){return this.service.listDocuments(Number(limit??50));}
  @Patch(':id') @RequirePermissions('documents.write','documents.read')
  change(@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,unknown>){return this.service.changeDocument(id,body);}
  @Post() @RequirePermissions('documents.write') upload(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.uploadDocument(req.user!.id,body);}
  @Get(':id/download') @RequirePermissions('documents.download') async download(@Param('id') id:string,@Res({passthrough:true}) res:Response){
    const file=await this.service.downloadDocument(id);
    res.setHeader('Content-Type',file.mediaType); res.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
    res.setHeader('Cache-Control','private, no-store'); return new StreamableFile(file.bytes);
  }
  @Post(':id/link/:workItemId') @RequirePermissions('documents.write') link(@Param('id') id:string,@Param('workItemId') taskId:string,@Body() body:{relationType?:string}){return this.service.linkDocument(taskId,id,body.relationType??'supporting');}
}
