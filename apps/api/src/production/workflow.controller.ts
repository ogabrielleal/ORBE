import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator.js';
import { RequireFeatures } from '../common/decorators/require-features.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { ProductionService } from './production.service.js';

@RequireFeatures('workflow.core')
@Controller('tenants/current/workflow')
export class WorkflowController {
  constructor(private readonly service:ProductionService){}
  @Get('tasks') @RequirePermissions('workflow.read') list(@Query('status') status?:string,@Query('establishmentId') establishmentId?:string,@Query('competence') competence?:string,@Query('limit') limit?:string,@Query('offset') offset?:string){
    return this.service.listTasks({status,establishmentId,competence,limit:Number(limit??50),offset:Number(offset??0)});
  }
  @Get('tasks/:id') @RequirePermissions('workflow.read') get(@Param('id') id:string){return this.service.getTask(id);}
  @Post('tasks/:id/transitions') @RequirePermissions('workflow.transition') transition(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{toStatus:string;reason?:string}){return this.service.transitionTask(req.user!.id,id,body.toStatus,body.reason);}
  @Post('tasks/:id/comments') @RequirePermissions('workflow.comment') comment(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{message:string}){return this.service.addComment(req.user!.id,id,body.message);}
  @Patch('tasks/:taskId/checklist/:itemId') @RequirePermissions('workflow.checklist') checklist(@Req() req:AuthenticatedRequest,@Param('taskId') taskId:string,@Param('itemId') itemId:string,@Body() body:{status:string;notes?:string}){return this.service.updateChecklist(req.user!.id,taskId,itemId,body.status,body.notes);}
  @Post('tasks/:id/assignments') @RequirePermissions('workflow.assign') assign(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{userId:string;assignmentType:string}){return this.service.assignTask(req.user!.id,id,body.userId,body.assignmentType);}
  @Post('tasks/:id/dependencies') @RequirePermissions('workflow.dependency') dependency(@Param('id') id:string,@Body() body:{dependsOnWorkItemId:string}){return this.service.addDependency(id,body.dependsOnWorkItemId);}
  @Get('tasks/:id/approvals') @RequirePermissions('workflow.read') approvals(@Param('id') id:string){return this.service.listApprovals(id);}
  @Post('tasks/:id/approvals') @RequirePermissions('workflow.review') approval(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{approvalType:string;approverUserId?:string}){return this.service.createApproval(req.user!.id,id,body.approvalType,body.approverUserId);}
  @Post('approvals/:id/decision') @RequirePermissions('workflow.review') decision(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:{decision:string;notes?:string}){return this.service.decideApproval(req.user!.id,id,body.decision,body.notes);}
  @Get('deliveries') @RequirePermissions('portal.delivery.read') deliveries(@Query('limit') limit?:string){return this.service.listDeliveries(Number(limit??50));}
  @Post('deliveries') @RequirePermissions('workflow.review') delivery(@Req() req:AuthenticatedRequest,@Body() body:any){return this.service.createDelivery(req.user!.id,body);}
  @Post('deliveries/:id/acknowledge') @RequirePermissions('portal.delivery.acknowledge') acknowledge(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.acknowledgeDelivery(req.user!.id,id);}
}
