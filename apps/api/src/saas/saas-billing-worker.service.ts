import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { env } from '../config/env.js';
import { SaasBillingService } from './saas-billing.service.js';

@Injectable()
export class SaasBillingWorkerService implements OnModuleInit,OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  private busy=false;
  constructor(private readonly billing:SaasBillingService){}
  onModuleInit(){
    if(!['worker','all'].includes(env.ORBE_PROCESS_ROLE)||!env.ORBE_AUTOMATION_USER_ID)return;
    this.timer=setInterval(()=>void this.tick(),60_000);
    this.timer.unref?.();
    void this.tick();
  }
  onModuleDestroy(){if(this.timer)clearInterval(this.timer);}
  private async tick(){
    if(this.busy||!env.ORBE_AUTOMATION_USER_ID)return;
    this.busy=true;
    try{await this.billing.runBillingCycle(env.ORBE_AUTOMATION_USER_ID);}
    catch(error){console.error('[ORBE SaaS billing worker]',error instanceof Error?error.message:error);}
    finally{this.busy=false;}
  }
}
