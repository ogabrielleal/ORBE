import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { env } from '../config/env.js';
import { ManagementService } from './management.service.js';

@Injectable()
export class ManagementAutomationService implements OnModuleInit, OnModuleDestroy {
 private readonly logger=new Logger(ManagementAutomationService.name);
 private timer?:NodeJS.Timeout;
 private running=false;
 constructor(private readonly management:ManagementService){}
 onModuleInit(){
  if(!['worker','all'].includes(env.ORBE_PROCESS_ROLE))return;
  if(!env.ORBE_AUTOMATION_USER_ID){this.logger.warn('ORBE_AUTOMATION_USER_ID is not configured; scheduled D-domain automations remain manual.');return;}
  const run=()=>void this.run();
  this.timer=setInterval(run,5*60_000);this.timer.unref();run();
 }
 onModuleDestroy(){if(this.timer)clearInterval(this.timer);}
 private async run(){if(this.running||!env.ORBE_AUTOMATION_USER_ID)return;this.running=true;try{const result=await this.management.runAutomations(env.ORBE_AUTOMATION_USER_ID);this.logger.log(`D automations executed: ${JSON.stringify(result)}`);}catch(error){this.logger.error('D automation run failed.',error instanceof Error?error.stack:undefined);}finally{this.running=false;}}
}
