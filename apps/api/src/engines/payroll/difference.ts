import { calculatePayroll, type PayrollRulePack, type PayrollEmployeeInput } from './payroll.engine.js';
import { toBigIntCents } from '../money.js';
type Payroll = ReturnType<typeof calculatePayroll>;
type Correction = {employeeId:string; correctedSalaryCents?:string|number; events:PayrollEmployeeInput['events']};
export function calculateDifference(competence:string, original:Payroll, originals:PayrollEmployeeInput[], corrections:Correction[], pack:PayrollRulePack){
  const revisedInputs=corrections.map(change=>{
    const previous=originals.find(row=>row.employeeId===change.employeeId);
    if(!previous) throw new Error('Colaborador ausente da folha original.');
    const salary=toBigIntCents(change.correctedSalaryCents??0);
    if(salary<0n) throw new Error('Salário retificado inválido.');
    return {...previous,monthlySalaryCents:salary?salary.toString():previous.monthlySalaryCents,
      events:[...previous.events,...change.events]};
  });
  const revised=calculatePayroll({competence,employees:revisedInputs},pack);
  const employees=revised.employees.map(current=>{
    const prior=original.employees.find(row=>row.employeeId===current.employeeId);
    if(!prior) throw new Error('Resultado anterior ausente.');
    const delta=(key:keyof typeof current)=>String(BigInt(String(current[key]))-BigInt(String(prior[key])));
    const grossEarningsCents=delta('grossEarningsCents'),totalDeductionsCents=delta('totalDeductionsCents'),netPayCents=delta('netPayCents');
    if(BigInt(grossEarningsCents)<=0n || BigInt(netPayCents)<0n || BigInt(totalDeductionsCents)<0n)
      throw new Error('Sem diferença positiva ou há restituição. Revisar em retificação separada.');
    return {employeeId:current.employeeId,grossEarningsCents,totalDeductionsCents,netPayCents,
      socialSecurityCents:delta('socialSecurityCents'),incomeTaxCents:delta('incomeTaxCents'),
      fgtsEmployerChargeCents:delta('fgtsEmployerChargeCents'),otherEmployerChargesCents:delta('otherEmployerChargesCents'),
      original:prior,recalculated:current};
  });
  const sum=(k:keyof typeof employees[number])=>employees.reduce((a,e)=>a+BigInt(String(e[k])),0n);
  return {engineCode:'ORBE-PAYROLL-1',competence,employees,requiresTechnicalReview:true,requiresEmployerApproval:true,
    totalGrossCents:String(sum('grossEarningsCents')),totalDeductionsCents:String(sum('totalDeductionsCents')),
    totalNetCents:String(sum('netPayCents')),totalEmployerChargesCents:String(sum('fgtsEmployerChargeCents')+sum('otherEmployerChargesCents'))};
}
