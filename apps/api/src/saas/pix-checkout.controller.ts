import { Body, Controller, Get, Header, Param, Post, Req } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator.js';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { PixCheckoutService } from './pix-checkout.service.js';

@Controller('checkout/pix')
export class PixCheckoutController {
  constructor(private readonly service:PixCheckoutService){}
  @Public() @SkipTenant('public') @Get('plans') @Header('Cache-Control','no-store')
  plans(){return this.service.catalog();}
  @SkipTenant('identity') @Post() @Header('Cache-Control','no-store')
  start(@Req() req:AuthenticatedRequest,@Body() body:Record<string,unknown>){
    return this.service.start(req.user!.id,body);
  }
  @SkipTenant('identity') @Post(':txid/check') @Header('Cache-Control','no-store')
  check(@Req() req:AuthenticatedRequest,@Param('txid') txid:string){
    return this.service.check(req.user!.id,txid);
  }
}
