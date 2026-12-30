import {isDeepStrictEqual} from 'node:util';
import {calculateFiscal,type FiscalInput,type FiscalRulePack} from './fiscal.engine.js';
import {publicSources} from './document-review.js';

export function isSimple(regime:string){
  return ['SIMPLES','SIMPLES_NACIONAL','SN'].includes(regime.trim().toUpperCase().replace(/\s+/g,'_'));
}

// Keep simulations independent of the rules for recording an assessment.
export function transitionIssue(month:string,regime:string,code:string){
  const tax=code.toUpperCase().trim();
  // Start moved from January to March by the agreement ratified in ADIs 8.053 and 8.071 (STF, 21 Dec 2026).
  if(month<'2027-03'&&tax==='IS')return 'IS com cobrança a partir de março de 2027. ADCT, art. 126, I, b, e ADIs 8.053 e 8.071. Confira se o Plenário do STF manteve a data.';
  if(!['IBS','CBS'].includes(tax))return;
  if(month<'2026-01')return 'Confira o início da transição de IBS e CBS em 2026.';
  // Same agreement: the rates only appear on invoices, as a test, until 28 Feb. Nothing is due.
  if(month==='2027-01'||month==='2027-02')return tax+' com cobrança a partir de março de 2027. Em janeiro e fevereiro o destaque na nota é só teste. ADIs 8.053 e 8.071. Confira se o Plenário do STF manteve a data.';
  if(month.startsWith('2026-')&&isSimple(regime))
    return 'As alíquotas de transição de IBS e CBS de 2026 não se aplicam ao Simples Nacional. LC 214/2025, art. 348, III, c.';
}

type Snapshot={
  id:string;status:string;pack:string;version:number;authorized:boolean;tax:string;
  input:FiscalInput&{establishmentId:string;taxCode?:string;useBatchItems?:boolean;roundingScope?:string};
  stored:ReturnType<typeof calculateFiscal>;rules:FiscalRulePack;sources:unknown;
};
type Context={company:string;month:string;regime?:string;pack?:string;jurisdictionType?:string;jurisdictionCode?:string};

export function verifyAssessments(ctx:Context,records:Snapshot[]){
  const history=new Map<string,FiscalInput['items']>();
  return records.map(row=>{
    const {input,stored,rules}=row;
    const code=stored?.taxCode??'';
    const issues:string[]=[];
    const sources=publicSources(row.sources);
    if(!row.authorized||!sources.length)issues.push('Confira vigência, aprovação independente e fontes da versão.');
    if(!['approved','transmitted'].includes(row.status))issues.push('Apuração ainda não aprovada.');
    if(!code||input?.establishmentId!==ctx.company||input?.competence!==ctx.month||input?.regimeCode!==ctx.regime||
      row.pack!==ctx.pack||input?.jurisdiction?.type!==ctx.jurisdictionType||input?.jurisdiction?.code!==ctx.jurisdictionCode)
      issues.push('A configuração da empresa diverge da apuração.');
    const block=transitionIssue(ctx.month,ctx.regime??'',code);
    if(block)issues.push(block);
    let calculated:string|null=null;
    try{
      const pack=input.useBatchItems?{...rules,rules:rules.rules.filter(r=>r.taxCode===input.taxCode)}:rules;
      const prior=input.useBatchItems&&input.roundingScope==='PERIOD'?(history.get(code)??[]):[];
      const result=calculateFiscal(input,pack,prior);
      calculated=result.totalTaxCents;
      if(calculated!==row.tax||!isDeepStrictEqual(result,stored))issues.push('O recálculo difere da memória ou do imposto registrado.');
    }catch{issues.push('Não foi possível reproduzir o cálculo desta versão.');}
    if(input?.useBatchItems&&Array.isArray(input.items))history.set(code,[...history.get(code)??[],...input.items]);
    return {id:row.id,code,pack:row.pack,version:row.version,tax:row.tax,calculated,issues};
  });
}
export type FiscalSnapshot=Snapshot;

