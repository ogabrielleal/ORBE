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
  stMarginBps:/^(0|[1-9]\d{0,4})$/,
  // Whether the goods bought are used in the industrial process, which gives credit of IPI.
  ipiCredit:/^(YES|NO)$/,
  // What the goods bought are for. Resale, input, use or fixed asset decide anticipation, DIFAL and credit.
  purchaseUse:/^(RESALE|INPUT|USE|ASSET)$/};
const isAnswer=(field:string):field is keyof typeof answers=>Object.hasOwn(answers,field);
const bases=['icmsBaseCents','ipiBaseCents','pisBaseCents','cofinsBaseCents','issBaseCents','reformBaseCents','isBaseCents','ibsSimplesCents','cbsSimplesCents','icmsCents','ipiCents','icmsSimplesCents','icmsStBaseCents','icmsStCents','issCents','issWithheldCents',
  'grossCents','quantityMilli','taxableBaseCents','pisCents','cofinsCents','ibsCents','cbsCents','isCents'] as const;
type Base=typeof bases[number];
/** Texts that the reviewer can rewrite. The original stays in the XML file and in the audit. */
const texts=['description','sku','unit','operation'] as const;
const isText=(field:string):field is typeof texts[number]=>texts.some(key=>key===field);
const required=['grossCents','description','operation'];
const isBase=(field:string):field is Base=>bases.some(key=>key===field);
const schema=z.array(z.object({
  index:z.number().int().min(1),field:z.enum(['ncm','cfop','cest','cst','csosn','serviceCode','taxClass','reformCst','isClass','supplierRegime','internalRateBps','stMarginBps','ipiCredit','purchaseUse',...texts,...bases]),
  before:z.string().max(220),after:z.string().trim().max(220)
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
      after===before||(required.includes(field)&&!after)||(isText(field)&&/[<>\u0000-\u001f]/.test(after))||
      (!isBase(field)&&!isText(field)&&after&&!(isAnswer(field)?answers[field]:formats[field]).test(after)))
      throw new BadRequestException('Código ou item inválido na linha '+index+'.');
    seen.add(index+field);
    if(isBase(field)){
      if(after&&!/^\d{1,15}$/.test(after))throw new BadRequestException('Informe o valor do item '+index+' em centavos, sem sinal.');
      if(String(row[field]??'')!==before)throw new ConflictException('Os dados do item mudaram. Recarregue a conferência.');
      if(after)row[field]=after;else delete row[field];
      continue;
    }
    if(isText(field)){
      const own=(row as Record<string,unknown>)[field],shared=original as Record<string,unknown>;
      const current=own??row.metadata[field]??shared[field]??(shared.metadata as Record<string,unknown>|undefined)?.[field]??'';
      if(String(current).trim().slice(0,220)!==before)throw new ConflictException('Os dados do item mudaram. Recarregue a conferência.');
      if(own!=null)(row as Record<string,unknown>)[field]=after;else row.metadata[field]=after;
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
