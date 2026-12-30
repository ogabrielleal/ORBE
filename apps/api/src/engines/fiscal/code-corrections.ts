import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';

export const formats={
  ncm:/^\d{8}$/,cfop:/^[123567]\d{3}$/,cest:/^\d{7}$/,cst:/^\d{2,3}$/,csosn:/^\d{3}$/,
  serviceCode:/^[\d.]{2,15}$/,taxClass:/^\d{6}$/,reformCst:/^\d{3}$/,isClass:/^\d{6}$/
};
/** Answers of the reviewer about the item. They are not codes of the invoice, so the classifier ignores them. */
const answers={supplierRegime:/^(NORMAL|SIMPLES|MEI)$/,
  // Rate of the product inside the state, for the DIFAL on purchases. The pack says which ones exist.
  internalRateBps:/^[1-9]\d{2,3}$/,
  // IVA-ST of the product. Zero means that it is not under substitution in the state.
  stMarginBps:/^(0|[1-9]\d{0,4})$/};
const isAnswer=(field:string):field is keyof typeof answers=>Object.hasOwn(answers,field);
const bases=['icmsBaseCents','ipiBaseCents','pisBaseCents','cofinsBaseCents','issBaseCents','reformBaseCents','isBaseCents','ibsSimplesCents','cbsSimplesCents','icmsCents','icmsSimplesCents','icmsStBaseCents','icmsStCents','issCents','issWithheldCents'] as const;
type Base=typeof bases[number];
const isBase=(field:string):field is Base=>bases.some(key=>key===field);
const schema=z.array(z.object({
  index:z.number().int().min(1),field:z.enum(['ncm','cfop','cest','cst','csosn','serviceCode','taxClass','reformCst','isClass','supplierRegime','internalRateBps','stMarginBps',...bases]),
  before:z.string().max(220),after:z.string().max(15)
}).strict()).min(1).max(10000);
export function applyCorrections(raw:unknown,input:unknown,reason?:string){
  const parsed=schema.safeParse(input);
  const original=raw as {items?:({metadata?:Record<string,string>}&Partial<Record<Base,string>>)[]};
  if(!parsed.success||!Array.isArray(original?.items)||typeof reason!=='string'||!reason.trim())
    throw new BadRequestException('Confira os códigos e justifique a correção com a base legal.');
  const payload=structuredClone(original);
  const seen=new Set<string>();
  for(const {index,field,before,after} of parsed.data){
    const row=payload.items![index-1];
    if(!row||!row.metadata||Array.isArray(row.metadata)||typeof row.metadata!=='object'||seen.has(index+field)||
      after===before||(!isBase(field)&&after&&!(isAnswer(field)?answers[field]:formats[field]).test(after)))
      throw new BadRequestException('Código ou item inválido na linha '+index+'.');
    seen.add(index+field);
    if(isBase(field)){
      if(before!==''||row[field]!=null||!/^\d{1,15}$/.test(after))
        throw new BadRequestException('Só é permitido completar uma base ou um valor ausente, em centavos.');
      row[field]=after;
      continue;
    }
    if(String(row.metadata[field]??'').trim()!==before)
      throw new ConflictException('Os dados do item mudaram. Recarregue a conferência.');
    row.metadata[field]=after;
  }
  for(const {index} of parsed.data){
    const m=payload.items![index-1]!.metadata!;
    if((m.cst&&m.csosn)||(m.taxClass&&m.reformCst&&!m.taxClass.startsWith(m.reformCst)))
      throw new BadRequestException('Classificações incompatíveis no item '+index+'.');
  }
  return {payload,changes:parsed.data};
}
