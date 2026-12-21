import { z } from 'zod';

const code=z.string().trim().min(1).max(160);
const amount=z.string().regex(/^(0|[1-9]\d{0,29})$/);
const breakdown=['inssCents','irrfCents','fgtsCents'] as const;
const reference=z.object({
  schemaVersion:z.literal(1),competence:z.string(),establishmentId:z.string().uuid(),
  accounts:z.array(z.object({accountCode:code,debitCents:amount,creditCents:amount}).strict()),
  taxes:z.array(z.object({taxCode:code,taxCents:amount,creditsCents:amount}).strict()),
  payroll:z.array(z.object({employerCode:code,runType:code,grossCents:amount,deductionsCents:amount,netCents:amount,chargesCents:amount,
    inssCents:amount.optional(),irrfCents:amount.optional(),fgtsCents:amount.optional()}).strict()
    .refine(row=>breakdown.every(k=>row[k]===undefined)||breakdown.every(k=>row[k]!==undefined)))
}).strict();
export type Snapshot=z.infer<typeof reference>;
export function comparePeriod(actual:Snapshot,data:unknown){
  const parsed=reference.safeParse(data);
  if(!parsed.success)throw new Error('Referência inválida. Confira o modelo e os centavos em '+parsed.error.issues[0]?.path.join('.'));
  const expected=parsed.data;
  if(expected.competence!==actual.competence||expected.establishmentId!==actual.establishmentId)
    throw new Error('Empresa ou competência divergente na referência.');
  const differences:Array<{section:string;key:string;field:string;reportedCents?:string;calculatedCents?:string;differenceCents?:string}>=[];
  let checked=0;
  for(const section of ['accounts','taxes','payroll'] as const){
    const index=(snapshot:Snapshot)=>{
      const map=new Map<string,Record<string,string>>();
      for(const row of snapshot[section]){
        const key='accountCode' in row?row.accountCode:'taxCode' in row?row.taxCode:row.employerCode+' / '+row.runType;
        if(map.has(key)) throw new Error('Chave duplicada em '+section+' · '+key);
        map.set(key,row);
      }
      return map;
    };
    const recorded=index(actual), imported=index(expected);
    for(const key of new Set([...recorded.keys(),...imported.keys()])){
      const first=recorded.get(key), second=imported.get(key);
      if(!first||!second){
        differences.push({section,key,field:!first?'Ausente no ORBE':'Ausente na referência'});
        continue;
      }
      // Compare only the fields supplied by the reference, including optional payroll details.
      for(const [field,reported] of Object.entries(second)){
        if(!field.endsWith('Cents'))continue;
        checked++;
        const value=first[field];
        if(value==null)throw new Error('Detalhamento indisponível no ORBE em '+key+' · '+field);
        const delta=BigInt(value)-BigInt(reported);
        if(delta)differences.push({section,key,field,reportedCents:reported,calculatedCents:value,differenceCents:String(delta)});
      }
    }
  }
  if(!checked&&!differences.length)throw new Error('Não há movimento para comparar.');
  const payrollDetail=expected.payroll.length===0?'none':expected.payroll.every(r=>r.inssCents!==undefined)?'complete':'totals_only_or_partial';
  return {payrollDetail,competence:actual.competence,establishmentId:actual.establishmentId,checked,matched:!differences.length,differences};
}
