import { type FiscalItemInput } from './fiscal.engine.js';
import { dimensions } from './select-rule.js';
import { asCents,assertNonNegative,toBigIntCents,type Cents } from '../money.js';

export interface BatchDocument {
  id:string;
  gross:string;
  status:string;
  payload:Record<string,unknown>;
}
type Inputs={taxCode?:string;rbt12Cents?:Cents;fs12Cents?:Cents};

export function batchItems(documents:BatchDocument[],inputs:Inputs):FiscalItemInput[]{
  if(!documents.length)throw new Error('Lote sem documentos.');
  return documents.flatMap(doc=>{
    if(doc.status!=='validated')throw new Error('Documento ainda não validado.');
    const gross=toBigIntCents(doc.gross);
    assertNonNegative(gross,'Total do documento');
    const payload=doc.payload;
    const parts=payload?.items??[{grossCents:doc.gross,...payload}];
    if(!Array.isArray(parts)||!parts.length)throw new Error('Documento sem itens fiscais.');
    let sum=0n;
    const lines=parts.map((part,index)=>{
      if(!part||typeof part!=='object'||Array.isArray(part))throw new Error('Item fiscal inválido.');
      const line=toBigIntCents(part.grossCents,'grossCents');
      assertNonNegative(line,'Valor do item');
      sum+=line;
      const code=inputs.taxCode?.toUpperCase();
      const bases:Record<string,string>={IBS:'reformBaseCents',CBS:'reformBaseCents',IS:'isBaseCents',
        ICMS:'icmsBaseCents',PIS:'pisBaseCents',COFINS:'cofinsBaseCents',IPI:'ipiBaseCents',ISS:'issBaseCents'};
      const field=code&&Object.hasOwn(bases,code)?bases[code]:undefined;
      const dedicated=field?part[field]:undefined;
      if((code==='IBS'||code==='CBS'||code==='IS')&&payload.xmlOrigin===true&&dedicated==null)
        throw new Error('Informe a base específica de '+code+' no item '+(index+1)+' do documento '+doc.id+'.');
      const base=toBigIntCents(dedicated??part.taxableBaseCents??line,'taxableBaseCents');
      assertNonNegative(base,'Base informada');
      const metadata:Record<string,string>={documentId:doc.id,documentLine:String(index+1),grossCents:asCents(line)};
      for(const key of dimensions){
        if(key==='regimeCode')continue;
        const value=part.metadata?.[key];
        if(value===undefined||value==='')continue;
        if(typeof value!=='string'||!value.trim())throw new Error('Enquadramento inválido em '+key);
        metadata[key]=value.trim();
      }
      if(code==='IS'&&part.metadata?.isClass){
        if(!/^\d{6}$/.test(part.metadata.isClass))throw new Error('Classificação de IS inválida.');
        metadata.taxClass=part.metadata.isClass;
      }
      if(metadata.operation===undefined)throw new Error('Informe a natureza da operação no documento normalizado.');
      return {lineId:doc.id+'-'+(index+1),ruleCode:'',amountCents:asCents(base),metadata,
        rbt12Cents:inputs.rbt12Cents,fs12Cents:inputs.fs12Cents,quantityMilli:part.quantityMilli,unit:part.unit};
    });
    if(sum!==gross)throw new Error('A soma dos itens diverge do valor bruto do documento '+doc.id);
    return lines;
  });
}
