import { toBigIntCents, type Cents } from '../money.js';

export type PayrollComparison={
  competence:string;
  esocialInssCents:Cents;
  esocialIrrfCents:Cents;
  fgtsDigitalCents:Cents;
  dctfPayrollCents:Cents;
};

type RunRow={
  socialSecurityCents:Cents;
  incomeTaxCents:Cents;
  fgtsEmployerChargeCents:Cents;
  employerBreakdown?:{totalCents:Cents};
  original?:RunRow;
  recalculated?:RunRow;
};

export function reconcileRun(items:RunRow[],input:PayrollComparison){
  if(!items.length)throw new Error('Folha sem itens.');
  let social=0n, income=0n, deposit=0n, payroll=0n;
  const charges=(record:RunRow)=>{
    if(record?.employerBreakdown?.totalCents===undefined)
      throw new Error('Folha sem detalhamento de CPP, RAT e terceiros. Revise o pacote antes da conferência.');
    return toBigIntCents(record.employerBreakdown.totalCents);
  };
  for(const item of items){
    social+=toBigIntCents(item.socialSecurityCents);
    income+=toBigIntCents(item.incomeTaxCents);
    deposit+=toBigIntCents(item.fgtsEmployerChargeCents);
    payroll+=item.original&&item.recalculated?charges(item.recalculated)-charges(item.original):charges(item);
  }
  function compare(field:Exclude<keyof PayrollComparison,'competence'>,calculated:bigint){
    const reported=toBigIntCents(input[field],field);
    if(reported<0n)throw new Error('Referência negativa inválida.');
    return {field,reportedCents:String(reported),calculatedCents:String(calculated),differenceCents:String(calculated-reported)};
  }
  const lines=[compare('esocialInssCents',social),compare('esocialIrrfCents',income),
    compare('fgtsDigitalCents',deposit),compare('dctfPayrollCents',social+payroll)];
  return {scope:'Conferência local da folha selecionada, sem multa rescisória, compensações ou demais origens da declaração.',
    lines,matched:lines.every(x=>x.differenceCents==='0'),transmissionAttempted:false};
}
