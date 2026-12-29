import { z } from 'zod';
import { isRealIsoDate } from '../money.js';

const rate=z.number().int().min(0).max(10000);
const money=z.union([z.string().regex(/^\d+$/),z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)]);
const positive=z.number().int().positive();
const code=z.string().trim().min(1);
const incidence=z.object({incomeTax:z.boolean(),socialSecurity:z.boolean(),fgts:z.boolean()});
const component=z.object({
  code,description:code,nature:z.enum(['EARNING','DEDUCTION']),
  method:z.enum(['SALARY_BALANCE','NOTICE_DAYS','THIRTEENTH_PRORATA','VACATION_PRORATA','FIXED','PERCENTAGE_OF_SALARY','AVERAGE_MULTIPLIER']),
  daysDivisor:positive.optional(),annualDivisor:z.literal(12).optional(),
  group:z.enum(['THIRTEENTH','MONTHLY','VACATION','EXEMPT']).optional(),
  incidences:incidence.optional(),rateBps:z.number().int().min(0).max(100000).optional(),
  fixedAmountCents:money.optional(),includeAverage:z.boolean().optional(),addThird:z.boolean().optional()
}).refine(c=>{
  if(c.nature==='EARNING'&&(!c.group||!c.incidences))return false;
  if(c.group==='EXEMPT'&&c.incidences&&Object.values(c.incidences).some(Boolean))return false;
  if(c.addThird&&c.method!=='VACATION_PRORATA')return false;
  if(c.method==='THIRTEENTH_PRORATA')return !!c.annualDivisor;
  if(c.method==='FIXED')return c.fixedAmountCents!==undefined;
  if(c.method==='AVERAGE_MULTIPLIER'||c.method==='PERCENTAGE_OF_SALARY')return c.rateBps!==undefined&&!c.includeAverage;
  return !!c.daysDivisor;
});
const unique=(items:{code:string}[])=>new Set(items.map(r=>r.code)).size===items.length;
const hourlyMethods=['OVERTIME','HOURLY_MULTIPLIER'];
const rubric=z.object({
  nature:z.string(),method:z.string(),
  incidences:z.object({incomeTax:z.boolean().optional(),socialSecurity:z.boolean().optional(),fgts:z.boolean().optional()}).optional(),
  reducesBases:z.boolean().optional(),incomeTaxDeduction:z.boolean().optional(),overtimeBase:z.boolean().optional(),
  hourlyDivisors:z.array(z.object({validFrom:z.string().refine(isRealIsoDate),divisor:positive})).min(1)
    .refine(list=>list.every((r,i)=>!i||r.validFrom>list[i-1]!.validFrom)).optional()
}).refine(r=>{
  const flagged=Object.values(r.incidences??{}).some(Boolean);
  if(r.nature==='DEDUCTION'){
    // Without this choice the engine cannot tell an absence from a union fee.
    if(flagged&&r.reducesBases===undefined)return false;
    if(r.reducesBases&&(!flagged||(r.incomeTaxDeduction&&r.incidences?.incomeTax)))return false;
  }else if(r.reducesBases!==undefined||r.incomeTaxDeduction!==undefined)return false;
  if(r.overtimeBase&&(r.nature!=='EARNING'||hourlyMethods.includes(r.method)))return false;
  return !r.hourlyDivisors||hourlyMethods.includes(r.method);
});
const payroll=z.object({
  rubrics:z.array(rubric).optional(),
  unpaidProration:z.enum(['CALENDAR_DAYS','FIXED_30']).optional(),
  leaveTreatment:z.partialRecord(z.enum(['SICK_LEAVE','MATERNITY','PATERNITY','OTHER']),z.enum(['PAID','UNPAID'])).optional(),
  vacationProration:z.enum(['CALENDAR_DAYS','FIXED_30']).optional(),
  fgtsRateBps:rate,admissionProration:z.enum(['CALENDAR_DAYS','FIXED_30']).optional(),
  socialSecurity:z.object({
    method:z.enum(['TABLE','MARGINAL','MARGINAL_TRUNCATED']).optional(),maxBaseCents:money.optional(),
    bands:z.array(z.object({deductionCents:money.optional()}))
  }).refine(s=>!s.method||s.method==='TABLE'||s.bands.every(b=>Number(b.deductionCents??0)===0)),
  incomeTax:z.object({
    dependentDeductionCents:money.optional(),simplifiedDeductionCents:money.optional(),useSimplifiedDeduction:z.boolean().optional(),
    reduction:z.object({fullUntilCents:money,endCents:money,maximumCents:money,interceptCents:money,
      slopeMillionths:z.number().int().min(0)}).refine(r=>Number(r.endCents)>Number(r.fullUntilCents)).optional()
  }).refine(r=>!r.useSimplifiedDeduction||r.simplifiedDeductionCents!==undefined),
  employerRates:z.object({cppBps:rate,ratBps:rate,thirdPartyBps:rate,fapTenThousandths:z.number().int().min(0).max(100000)}).optional(),
  events:z.object({
    vacation:z.object({
      divisor:positive,additionalFractionDivisor:positive.optional(),additionalRateBps:rate.optional(),
      baseIncidences:incidence,additionalIncidences:incidence
    }).refine(v=>(v.additionalFractionDivisor===undefined)!==(v.additionalRateBps===undefined)).optional(),
    thirteenth:z.object({advanceProjection:z.enum(['YEAR_END','COMPETENCE']).optional(),annualDivisor:z.literal(12),incidences:incidence,advanceRateBps:rate.min(1).optional()}).optional(),
    proLabore:z.object({contributionBps:rate,cppBps:rate,maxBaseCents:money.refine(v=>Number(v)>0)}).optional(),
    terminationProfiles:z.array(z.object({code,fineRateBps:rate.optional(),
      noticeScale:z.object({initialDays:positive,daysPerCompletedYear:z.number().int().min(0),maximumDays:positive})
        .refine(scale=>scale.maximumDays>=scale.initialDays).optional(),
      components:z.array(component).min(1).refine(unique)})).refine(unique).optional()
  }).optional()
});
export function checkPayrollConfig(rules:unknown){
  const result=payroll.safeParse(rules);
  if(!result.success)throw new Error('Parâmetro de folha incompleto ou incompatível em '+result.error.issues[0]!.path.join('.'));
}
