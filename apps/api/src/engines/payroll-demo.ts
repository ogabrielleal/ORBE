import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { calculatePayroll, type PayrollRulePack } from './payroll/payroll.engine.js';
import { partnerNet, terminationNet, thirteenthNet, vacationNet } from './payroll/settlement.js';

// Synthetic rates, isolated from rule versions, customer records and posted calculations.
const schema=z.object({
  competence:z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
  kind:z.enum(['MONTHLY','VACATION','THIRTEENTH','ADVANCE','TERMINATION','PRO_LABORE']),
  amount:z.string().regex(/^[1-9]\d{0,12}$/),
  days:z.number().int().min(1).max(30),avos:z.number().int().min(0).max(12),
  paid:z.string().regex(/^\d{1,13}$/)
}).strict();
const incidences={socialSecurity:true,incomeTax:true,fgts:true};
const bands=[{upToCents:null,rateBps:1000}];
const pack:PayrollRulePack={schemaVersion:1,currency:'BRL',baseSalaryIncidences:incidences,
  rubrics:[],socialSecurity:{bands},incomeTax:{bands},fgtsRateBps:800};

export function simulatePayroll(body:unknown){
  const parsed=schema.safeParse(body);
  if(!parsed.success)throw new BadRequestException('Confira a remuneração, os dias e os avos da simulação.');
  const {competence,kind,amount,days,avos,paid}=parsed.data;
  const input={employeeId:'EXEMPLO',advancePaidCents:paid};
  try{
    if(kind==='MONTHLY'){
      const item=calculatePayroll({competence,employees:[{...input,monthlySalaryCents:amount,events:[]}]},pack).employees[0]!;
      return {...item,totalEarningsCents:item.grossEarningsCents,netCents:item.netPayCents};
    }
    if(kind==='VACATION')return vacationNet({...input,days},amount,pack,{divisor:30,additionalFractionDivisor:3,baseIncidences:incidences,additionalIncidences:incidences});
    if(kind==='THIRTEENTH'||kind==='ADVANCE')return thirteenthNet({...input,avos,installment:kind==='ADVANCE'?'ADVANCE':'FINAL'},amount,pack,{annualDivisor:12,incidences,advanceRateBps:5000});
    if(kind==='PRO_LABORE')return partnerNet({...input,grossCents:amount},pack,{contributionBps:1100,maxBaseCents:500000,cppBps:2000});
    return terminationNet({...input,workedDays:days,thirteenthAvos:avos,vacationDays:0,noticeDays:0},amount,pack,
      {code:'EXEMPLO',components:[
        {code:'SALDO',description:'Saldo',method:'SALARY_BALANCE',group:'MONTHLY',incidences,nature:'EARNING',daysDivisor:30},
        {code:'DECIMO',description:'Proporcional',method:'THIRTEENTH_PRORATA',group:'THIRTEENTH',incidences,nature:'EARNING',annualDivisor:12}
      ]});
  }catch{throw new BadRequestException('Confira os valores e o adiantamento da simulação.');}
}
