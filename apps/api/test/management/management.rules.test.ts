import test from 'node:test';
import assert from 'node:assert/strict';
import { canApproveDifferentActor, customerHealthScore, financeEntryStatusForSettlement, riskScore, supportSlaMinutes } from '../../src/management/management.rules.js';

test('support SLA policy is deterministic by priority',()=>{
 assert.deepEqual(supportSlaMinutes('critical'),{response:15,resolution:120});
 assert.deepEqual(supportSlaMinutes('normal'),{response:240,resolution:1440});
});
test('customer health score is bounded and classified',()=>{
 assert.deepEqual(customerHealthScore({openTickets:0,overdueTickets:0,avgSatisfaction:5,slaCompliancePct:100}),{score:100,status:'healthy'});
 assert.equal(customerHealthScore({openTickets:10,overdueTickets:5,avgSatisfaction:1,slaCompliancePct:20}).status,'at_risk');
 assert.equal(customerHealthScore({openTickets:0,overdueTickets:0,avgSatisfaction:0,slaCompliancePct:0}).score,100);
});
test('risk score uses probability times impact',()=>{assert.equal(riskScore(4,5),20);assert.throws(()=>riskScore(6,1));});
test('approval requires a different actor',()=>{assert.equal(canApproveDifferentActor('a','b'),true);assert.equal(canApproveDifferentActor('a','a'),false);});
test('settlement status depends on entry nature',()=>{assert.equal(financeEntryStatusForSettlement('income'),'received');assert.equal(financeEntryStatusForSettlement('expense'),'paid');});
