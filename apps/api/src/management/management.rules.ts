export type Priority='low'|'normal'|'high'|'critical';
export function supportSlaMinutes(priority:Priority){return ({critical:{response:15,resolution:120},high:{response:60,resolution:480},normal:{response:240,resolution:1440},low:{response:480,resolution:2880}} as const)[priority];}
export function customerHealthScore(input:{openTickets:number;overdueTickets:number;avgSatisfaction:number;slaCompliancePct:number}){
 const raw=100-(Math.max(0,input.overdueTickets)*15)-(Math.max(0,input.openTickets)*3)+(Math.max(0,Math.min(5,input.avgSatisfaction))*2)+(Math.max(0,Math.min(100,input.slaCompliancePct))*.05);
 const score=Math.max(0,Math.min(100,Math.round(raw)));
 return {score,status:score>=75?'healthy':score>=45?'attention':'at_risk'} as const;
}
export function riskScore(probability:number,impact:number){if(!Number.isInteger(probability)||!Number.isInteger(impact)||probability<1||probability>5||impact<1||impact>5)throw new Error('Probability and impact must be integers from 1 to 5.');return probability*impact;}
export function canApproveDifferentActor(authorId:string,approverId:string){return Boolean(authorId&&approverId&&authorId!==approverId);}
export function financeEntryStatusForSettlement(type:'income'|'expense'|'transfer'|'adjustment'){return type==='income'?'received':'paid';}
