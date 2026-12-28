import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';

const formats={
  ncm:/^\d{8}$/,cfop:/^[123567]\d{3}$/,cest:/^\d{7}$/,cst:/^\d{2,3}$/,csosn:/^\d{3}$/,
  serviceCode:/^[\d.]{2,15}$/,taxClass:/^\d{6}$/,reformCst:/^\d{3}$/,isClass:/^\d{6}$/
};
const schema=z.array(z.object({
  index:z.number().int().min(1),field:z.enum(['ncm','cfop','cest','cst','csosn','serviceCode','taxClass','reformCst','isClass']),
  before:z.string().max(220),after:z.string().max(15)
}).strict()).min(1).max(10000);
export function applyCorrections(raw:unknown,input:unknown,reason?:string){
  const parsed=schema.safeParse(input);
  const original=raw as {items?:{metadata?:Record<string,string>}[]};
  if(!parsed.success||!Array.isArray(original?.items)||typeof reason!=='string'||!reason.trim())
    throw new BadRequestException('Confira os códigos e justifique a correção com a base legal.');
  const payload=structuredClone(original);
  const seen=new Set<string>();
  for(const {index,field,before,after} of parsed.data){
    const row=payload.items![index-1];
    if(!row||!row.metadata||Array.isArray(row.metadata)||typeof row.metadata!=='object'||seen.has(index+field)||
      (after&&!formats[field].test(after))||after===before)
      throw new BadRequestException('Código ou item inválido na linha '+index+'.');
    seen.add(index+field);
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
