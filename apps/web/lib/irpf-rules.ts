// Yearly IRPF rules typed in reais and percentages. The server keeps cents and basis points.
export type Bracket={upTo:string;rate:string;deduction:string};
export type Reference={title:string;url:string;checkedAt:string};
export type RulesDraft={year:string;rate:string;cap:string;legalCap:string;exemption:string;brackets:Bracket[];sources:Reference[]};
export type IrpfRules={simplifiedDeductionRateBps:number;simplifiedDeductionCapCents:string;legalDeductionCapCents?:string|null;annualExemptionCents?:string|null;
  brackets:{upToCents:string|null;rateBps:number;deductionCents:string}[]};

export const emptyBracket=():Bracket=>({upTo:'',rate:'',deduction:''});
export const emptyReference=():Reference=>({title:'',url:'',checkedAt:''});
/** No rate or limit is suggested: they come from the official source. */
export const emptyRules=(year:string):RulesDraft=>({year,rate:'',cap:'',legalCap:'',exemption:'',brackets:[emptyBracket()],sources:[emptyReference()]});

/** 1.234,56 · 1234,56 · 1234.56 · 1.234 (thousands). */
export function centsOf(text:string):string|undefined{
  const raw=text.replace(/R\$|\s/g,'');
  const plain=raw.includes(',')||/^\d{1,3}(\.\d{3})+$/.test(raw)?/^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(raw)?raw.replaceAll('.','').replace(',','.'):'':raw;
  const match=/^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(plain);
  return match?String(BigInt(match[1]!)*100n+BigInt((match[2]??'').padEnd(2,'0'))):undefined;
}
export function pointsOf(text:string):number|undefined{
  const match=/^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.replace(/[%\s]/g,''));
  const value=match?Number(match[1])*100+Number((match[2]??'').padEnd(2,'0')):NaN;
  return value<=10000?value:undefined;
}
export function reais(cents:string):string{
  const value=BigInt(cents);
  return (value/100n).toLocaleString('pt-BR')+','+String(value%100n).padStart(2,'0');
}
export const percent=(points:number)=>String(points/100).replace('.',',');

export function buildRules(draft:RulesDraft,today:string):{year:number;rules:IrpfRules;sources:Reference[];errors:string[];notes:string[]}{
  const errors:string[]=[],notes:string[]=[];
  function money(label:string,text:string,required=true){
    if(!text.trim()){if(required)errors.push(label+': informe o valor em reais.');return undefined;}
    const cents=centsOf(text);
    if(cents===undefined)errors.push(label+': use reais com até duas casas, como 1.250,90.');
    return cents;
  }
  function points(label:string,text:string){
    const value=pointsOf(text);
    if(value===undefined)errors.push(label+': informe de 0 a 100, com até duas casas.');
    return value??0;
  }
  const year=Number(draft.year);
  if(!/^\d{4}$/.test(draft.year)||year<2000||year>2200)errors.push('Ano-calendário: informe um ano entre 2000 e 2200.');
  const legal=money('Limite das deduções legais',draft.legalCap,false),exemption=money('Isenção anual',draft.exemption,false);
  const rules:IrpfRules={simplifiedDeductionRateBps:points('Desconto simplificado',draft.rate),simplifiedDeductionCapCents:money('Limite do desconto simplificado',draft.cap)??'0',
    ...(legal===undefined?{}:{legalDeductionCapCents:legal}),...(exemption===undefined?{}:{annualExemptionCents:exemption}),
    brackets:draft.brackets.map((row,index)=>{
      const name='Faixa '+(index+1);
      return {upToCents:index===draft.brackets.length-1?null:money(name+', limite',row.upTo)??'0',rateBps:points(name+', alíquota',row.rate),deductionCents:money(name+', parcela a deduzir',row.deduction)??'0'};
    })};
  const before=errors.length;
  rules.brackets.forEach((row,index)=>{
    const prior=rules.brackets[index-1];
    if(prior?.upToCents&&row.upToCents&&BigInt(row.upToCents)<=BigInt(prior.upToCents))errors.push('Faixa '+(index+1)+': o limite deve ser maior que o da faixa anterior.');
  });
  if(!errors.length&&!rules.brackets.some(b=>b.rateBps>0))errors.push('Informe ao menos uma faixa com alíquota maior que zero.');
  const sources=draft.sources.map(s=>({title:s.title.trim(),url:s.url.trim(),checkedAt:s.checkedAt})).filter(s=>s.title||s.url||s.checkedAt);
  if(!sources.length)errors.push('Informe ao menos uma fonte oficial.');
  sources.forEach((s,index)=>{
    let safe=false;
    try{safe=new URL(s.url).protocol==='https:';}catch{/* reported below */}
    if(!s.title||!safe||!s.checkedAt)errors.push('Fonte '+(index+1)+': informe título, endereço HTTPS e data da conferência.');
    else if(s.checkedAt>today)errors.push('Fonte '+(index+1)+': a data da conferência não pode ser futura.');
  });
  // With a consistent table the tax does not jump between brackets. Official rounding stays under one real.
  if(before===0)for(let i=1;i<rules.brackets.length;i++){
    const prior=rules.brackets[i-1]!,row=rules.brackets[i]!;
    const expected=BigInt(prior.deductionCents)+BigInt(prior.upToCents!)*BigInt(row.rateBps-prior.rateBps)/10000n;
    const gap=expected-BigInt(row.deductionCents);
    if(expected>=0n&&(gap>100n||gap< -100n))notes.push('Faixa '+(i+1)+': pela tabela, a parcela a deduzir seria R$ '+reais(String(expected))+'. Confira na fonte.');
  }
  return {year,rules,sources,errors,notes};
}

const record=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const whole=(value:unknown)=>(typeof value==='string'||typeof value==='number')&&/^\d+$/.test(String(value));
/** Older versions were pasted as JSON. Anything outside the known format is shown as it was saved. */
export function knownRules(value:unknown):value is IrpfRules{
  return record(value)&&whole(value.simplifiedDeductionRateBps)&&whole(value.simplifiedDeductionCapCents)
    &&[value.legalDeductionCapCents,value.annualExemptionCents].every(v=>v==null||whole(v))
    &&Object.keys(value).every(key=>['simplifiedDeductionRateBps','simplifiedDeductionCapCents','legalDeductionCapCents','annualExemptionCents','brackets'].includes(key))
    &&Array.isArray(value.brackets)&&value.brackets.length>0
    &&value.brackets.every(b=>record(b)&&(b.upToCents==null||whole(b.upToCents))&&whole(b.rateBps)&&whole(b.deductionCents));
}
export function referencesOf(value:unknown):Reference[]{
  return Array.isArray(value)?value.map(item=>record(item)?{title:String(item.title??''),url:String(item.url??''),checkedAt:String(item.checkedAt??'').slice(0,10)}:{...emptyReference(),title:String(item)}):[];
}
/** Starts a new version from a saved one. The sources must be checked again. */
export function draftFrom(year:number,rules:IrpfRules,references:unknown):RulesDraft{
  const money=(value?:string|number|null)=>value==null?'':reais(String(value));
  return {year:String(year),rate:percent(Number(rules.simplifiedDeductionRateBps)),cap:money(rules.simplifiedDeductionCapCents),legalCap:money(rules.legalDeductionCapCents),exemption:money(rules.annualExemptionCents),
    brackets:rules.brackets.map(b=>({upTo:money(b.upToCents),rate:percent(Number(b.rateBps)),deduction:money(b.deductionCents)})),
    sources:[...referencesOf(references).map(s=>({...s,checkedAt:''})),...(Array.isArray(references)&&references.length?[]:[emptyReference()])]};
}
