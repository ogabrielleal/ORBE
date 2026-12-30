import { type FiscalItemInput,type FiscalRulePack } from './fiscal.engine.js';
import { dimensions,selectRule } from './select-rule.js';
import { readStatedTax } from './local-taxes.js';
import { supplierRegime } from './supplier-regime.js';
import type { SublimitStatus } from './das-composition.js';
import { asCents,assertNonNegative,toBigIntCents,type Cents } from '../money.js';

export interface BatchDocument {
  id:string;
  gross:string;
  status:string;
  payload:Record<string,unknown>;
}
type Inputs={taxCode?:string;rbt12Cents?:Cents;fs12Cents?:Cents;sublimitStatus?:SublimitStatus};

const bases:Record<string,string>={IBS:'reformBaseCents',CBS:'reformBaseCents',IS:'isBaseCents',
  ICMS:'icmsBaseCents',PIS:'pisBaseCents',COFINS:'cofinsBaseCents',IPI:'ipiBaseCents',ISS:'issBaseCents'};

export function batchItems(documents:BatchDocument[],inputs:Inputs,scope?:{pack:FiscalRulePack;regime:string}):FiscalItemInput[]{
  const code=inputs.taxCode?.toUpperCase();
  const selectors=scope?.pack.rules.filter(r=>r.taxCode===code);
  const byOperation=selectors?.length&&selectors.every(r=>r.match?.operation);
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
      const field=code&&Object.hasOwn(bases,code)?bases[code]:undefined;
      const dedicated=field?part[field]:undefined;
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
      // Older manual entries used taxClass for IS. Imported XML has a separate cClassTribIS.
      const selective=part.metadata?.isClass||(payload.xmlOrigin===true?undefined:metadata.taxClass);
      if(selective){
        if(typeof selective!=='string'||!/^\d{6}$/.test(selective))throw new Error('Classificação de IS inválida.');
        metadata.isClass=selective;
      }
      if(code==='IS'){
        if(selective)metadata.taxClass=selective;
        else delete metadata.taxClass;
      }
      if(metadata.operation===undefined)throw new Error('Informe a natureza da operação no documento normalizado.');
      const purchase=(code==='IBS'||code==='CBS')&&part.direction!=='SAIDA';
      const supplier=purchase?supplierRegime(payload,part,code):undefined;
      if(supplier)metadata.supplierRegime=supplier;
      if(!metadata.supplierRegime&&selectors?.some(r=>r.match?.supplierRegime&&r.match.operation===metadata.operation))
        throw new Error('Informe o regime do fornecedor no item '+(index+1)+' do documento '+doc.id+'. O crédito de '+code+' depende dele.');
      const limited=purchase&&['SIMPLES','MEI'].includes(metadata.supplierRegime??'');
      const stated=limited?part[code==='IBS'?'ibsSimplesCents':'cbsSimplesCents']:undefined;
      const applies=(match:NonNullable<FiscalRulePack['rules'][number]['match']>)=>Object.entries(match)
        .every(([key,value])=>(key==='regimeCode'?scope?.regime:metadata[key])===value);
      const exempt=selectors?.some(r=>r.method==='NO_INCIDENCE'&&r.match&&applies(r.match));
      // Only a different operation explicitly covered by another automatic tax can be omitted.
      // A wrong NCM, missing selector or unknown operation must still block assessment.
      if(scope&&byOperation&&!selectors!.some(r=>r.match!.operation===metadata.operation)){
        const other=scope.pack.rules.some(r=>r.taxCode&&r.taxCode!==code&&r.match?.operation===metadata.operation&&
          !['ACTUAL_PROFIT','PRESUMPTIVE','NO_INCIDENCE'].includes(r.method)&&
          // ICMS and ISS never explain why a federal tax has no rule for the operation.
          !(r.taxSource&&code!=='ICMS'&&code!=='ISS')&&Object.entries(r.match!).every(([key,value])=>
            (key==='regimeCode'?scope.regime:key==='taxClass'?(r.taxCode==='IS'?metadata.isClass:part.metadata?.taxClass):metadata[key])===value));
        if(!other)throw new Error('Operação sem enquadramento no item '+(index+1)+' do documento '+doc.id+'.');
        return null;
      }
      if(scope&&selectors?.some(r=>r.taxSource)&&!exempt){
        const rule=selectRule(selectors,{...metadata,regimeCode:scope.regime});
        if(rule.taxSource){
          const {base:owed,due,stated:values}=readStatedTax(rule,part,line,'no item '+(index+1)+' do documento '+doc.id);
          return {lineId:doc.id+'-'+(index+1),ruleCode:'',amountCents:asCents(owed),metadata,documentTaxCents:asCents(due),stated:values};
        }
      }
      let unitOnly=false;
      if(field&&payload.xmlOrigin===true&&dedicated==null){
        if(code==='IS'&&scope&&selectors?.length){
          const rule=selectRule(selectors,{...metadata,regimeCode:scope.regime});
          unitOnly=rule.method==='SELECTIVE'&&rule.unitCents!==undefined&&rule.rateBps===undefined;
        }
        if(!unitOnly&&!exempt&&!limited)throw new Error('Informe a base específica de '+code+' no item '+(index+1)+' do documento '+doc.id+'.');
      }
      return {lineId:doc.id+'-'+(index+1),ruleCode:'',amountCents:asCents(unitOnly?0n:base),metadata,
        ...(inputs.sublimitStatus?{sublimitStatus:inputs.sublimitStatus}:{}),...(stated!=null&&stated!==''?{documentTaxCents:stated}:{}),
        rbt12Cents:inputs.rbt12Cents,fs12Cents:inputs.fs12Cents,quantityMilli:part.quantityMilli,unit:part.unit};
    });
    if(sum!==gross)throw new Error('A soma dos itens diverge do valor bruto do documento '+doc.id);
    return lines.filter(line=>line!==null);
  });
}
