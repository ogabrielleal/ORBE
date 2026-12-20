export type RetryState = 'queued'|'running'|'succeeded'|'failed'|'dead_letter'|'cancelled';
export function retryDelaySeconds(attempt:number,base=30,cap=3600):number {
  if(!Number.isInteger(attempt)||attempt<1) throw new Error('attempt must be a positive integer');
  return Math.min(cap,base*Math.pow(2,Math.min(attempt-1,20)));
}
export function canRetryIntegration(status:RetryState):boolean{return status==='failed'||status==='dead_letter';}
export function canPublishKnowledgeVersion(status:string):boolean{return status==='approved';}
export function canApproveChange(requesterId:string,approverId:string,status:string):boolean{return requesterId!==approverId&&status==='pending_approval';}
export function validCompetence(value:string):boolean{return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);}
