import type { Pack, Prefs } from './company-setup';

export type Area='payroll'|'accounting'|'fiscal';
export type Company={id:string;name:string;cnpj:string;revision:number;preferences:Prefs;regime?:string|null;state?:string|null;city?:string|null};
export type Employer={id:string;establishmentId:string;code:string};
export type Context={areas:readonly Area[];packs:readonly Pack[];accounts:readonly {code:string}[];employers:readonly Employer[];today?:string};

export const areaNames:Record<Area,string>={fiscal:'Fiscal',payroll:'Folha',accounting:'Contábil'};
export const fieldNames:Record<string,string>={
  fiscalPack:'Pacote fiscal',regimeCode:'Regime tributário',jurisdictionType:'Tipo de jurisdição',jurisdictionCode:'Local da jurisdição',taxCode:'Tributo para lote validado',ruleCode:'Regra fiscal',
  issCity:'Município do ISS',electronicBookState:'UF do livro eletrônico',electronicBookCode:'Obrigação estadual do livro',
  employerId:'Empregador',payrollPack:'Pacote de folha',categoryCode:'Categoria laboral',terminationCode:'Perfil de rescisão',advancePercent:'Adiantamento salarial (%)',
  debitAccount:'Conta de débito',creditAccount:'Conta de crédito',debitAccountCode:'Imposto devido · débito',creditAccountCode:'Imposto devido · crédito',
  creditDebitAccountCode:'Saldo a recuperar · débito',creditCreditAccountCode:'Saldo a recuperar · crédito',advanceAccount:'Adiantamentos a empregados',
  salaryExpenseAccount:'Despesa de remuneração',employerChargeExpenseAccount:'Despesa de encargos patronais',netPayableAccount:'Líquido a pagar',
  deductionsPayableAccount:'Descontos e retenções',employerChargesPayableAccount:'Encargos a recolher'
};
const accounts=['debitAccount','creditAccount','debitAccountCode','creditAccountCode','creditDebitAccountCode','creditCreditAccountCode','advanceAccount','salaryExpenseAccount',
  'employerChargeExpenseAccount','netPayableAccount','deductionsPayableAccount','employerChargesPayableAccount'];
const packFields=['fiscalPack','regimeCode','jurisdictionType','jurisdictionCode'];

export type GroupId='pack'|'rule'|'local'|'payroll'|'advance'|'employer'|'accounts';
/** What a model can bring. Partner and pro-labore belong to one company and are never copied. */
export const groups:{id:GroupId;area:Area;label:string;hint?:string;on:boolean}[]=[
  {id:'pack',area:'fiscal',label:'Pacote fiscal, regime, jurisdição e tributo',on:true},
  {id:'rule',area:'fiscal',label:'Regra fiscal',hint:'Depende da atividade, como o anexo do Simples.',on:false},
  {id:'local',area:'fiscal',label:'Município do ISS e livro estadual',hint:'Município e UF vêm do cadastro de cada empresa.',on:true},
  {id:'payroll',area:'payroll',label:'Pacote de folha, categoria e rescisão',on:true},
  {id:'employer',area:'payroll',label:'Empregador',hint:'Só quando a empresa tem um único empregador.',on:true},
  {id:'advance',area:'payroll',label:'Percentual de adiantamento',hint:'Confira a convenção coletiva de cada empresa.',on:false},
  {id:'accounts',area:'accounting',label:'Contas contábeis',on:true}
];

// Without these the routines ask for the value again. The others depend on what the company does and are not counted.
const needed:Record<Area,string[]>={
  fiscal:['fiscalPack','regimeCode','jurisdictionCode','taxCode'],payroll:['employerId','payrollPack','categoryCode'],
  accounting:accounts.filter(key=>!key.startsWith('creditDebit')&&!key.startsWith('creditCredit'))
};
export type Pending={missing:{area:Area;label:string}[];alerts:string[]};

export function pending(company:Company,{areas,packs,accounts:chart,employers,today=new Date().toLocaleDateString('sv-SE')}:Context):Pending{
  const p=company.preferences,missing:Pending['missing']=[],alerts:string[]=[];
  if(!company.regime)alerts.push('Sem regime tributário no cadastro. Informe o regime para receber um modelo.');
  for(const area of areas){
    if(area==='payroll'&&!p.employerId&&!employers.some(e=>e.establishmentId===company.id)){
      alerts.push('Sem empregador cadastrado. As pendências de folha não foram contadas.');
      continue;
    }
    for(const key of needed[area])if(!p[key])missing.push({area,label:fieldNames[key]!});
  }
  for(const [area,key] of [['fiscal','fiscalPack'],['payroll','payrollPack']] as const){
    const list=packs.filter(k=>k.department===area),code=p[key];
    // An empty list means that the options could not be read.
    if(!areas.includes(area)||!code||!list.length)continue;
    const pack=list.find(k=>k.code===code);
    if(!pack)alerts.push(fieldNames[key]+' sem versão ativa: '+code+'.');
    else if(area==='fiscal'&&pack.regime&&company.regime&&pack.regime!==company.regime)alerts.push('O pacote fiscal é de outro regime. Confira o cadastro.');
    // Ending within 60 days: the next version still needs sources, approval and activation.
    if(pack?.validTo&&Date.parse(pack.validTo)-Date.parse(today)<60*86400000)alerts.push(fieldNames[key]+(pack.validTo<today?' venceu em ':' vence em ')+pack.validTo.split('-').reverse().join('/')+'. Cadastre e ative a próxima versão.');
  }
  if(areas.includes('accounting')&&chart.length){
    const gone=accounts.filter(key=>p[key]&&!chart.some(a=>a.code===p[key])).map(key=>fieldNames[key]);
    if(gone.length)alerts.push('Contas fora do plano ativo: '+gone.join(', ')+'.');
  }
  return {missing,alerts};
}
export const situation=({missing,alerts}:Pending)=>missing.length?(missing.length===1?'Falta 1 item':'Faltam '+missing.length+' itens'):alerts.length?'A conferir':'Configuração completa';

export type Change={key:string;label:string;from:string;to:string;source:'modelo'|'cadastro'};
export type Plan={company:Company;preferences:Prefs;changes:Change[];kept:string[];notes:string[]};

/** Values the company would receive. Blank fields are filled; a different value is only replaced when asked. */
export function plan(model:Company,company:Company,chosen:readonly GroupId[],replace:boolean,{areas,packs,accounts:chart,employers}:Context):Plan{
  const next:Prefs={...company.preferences},from=model.preferences,changes:Change[]=[],kept:string[]=[],notes:string[]=[];
  const uses=(id:GroupId)=>chosen.includes(id)&&areas.includes(groups.find(g=>g.id===id)!.area);
  const free=(key:string,value?:string)=>!next[key]||next[key]===value||replace;
  function put(key:string,value:string|null|undefined,source:Change['source']='modelo'){
    if(!value||next[key]===value)return;
    if(next[key]&&(source==='cadastro'||!replace)){if(source==='modelo')kept.push(fieldNames[key]!);return;}
    changes.push({key,label:fieldNames[key]!,from:next[key]??'',to:value,source});next[key]=value;
  }
  const active=(area:Area,code?:string)=>{
    const list=packs.filter(p=>p.department===area);
    return !!code&&(!list.length||list.some(p=>p.code===code));
  };
  if(uses('pack')&&from.fiscalPack){
    const pack=packs.find(p=>p.department==='fiscal'&&p.code===from.fiscalPack);
    const place=from.jurisdictionType==='STATE'?company.state:from.jurisdictionType==='MUNICIPAL'?company.city:from.jurisdictionCode;
    if(!active('fiscal',from.fiscalPack))notes.push('O pacote fiscal do modelo não tem versão ativa e não será copiado.');
    else if(pack?.regime&&pack.regime!==company.regime)notes.push('O pacote fiscal do modelo é de outro regime e não será copiado.');
    else if((from.jurisdictionCode??'')!==(place??''))notes.push('O pacote fiscal do modelo é de outra UF ou município e não será copiado.');
    // Pack, regime and jurisdiction go together: a mix of two packs would calculate wrong.
    else if(packFields.every(key=>!from[key]||free(key,from[key]))){
      const changed=next.fiscalPack!==from.fiscalPack;
      for(const key of packFields)put(key,from[key]);
      put('taxCode',from.taxCode);
      if(changed&&next.ruleCode&&pack&&!pack.rules.some(r=>r.code===next.ruleCode)){
        changes.push({key:'ruleCode',label:fieldNames.ruleCode!,from:next.ruleCode,to:'',source:'modelo'});delete next.ruleCode;
      }
    }else kept.push(fieldNames.fiscalPack!);
  }
  if(uses('rule')&&from.ruleCode){
    if(next.fiscalPack===from.fiscalPack)put('ruleCode',from.ruleCode);
    else notes.push('A regra fiscal só é copiada entre empresas com o mesmo pacote.');
  }
  if(uses('local')){
    put('issCity',company.city,'cadastro');put('electronicBookState',company.state,'cadastro');
    if(next.electronicBookState&&next.electronicBookState===from.electronicBookState)put('electronicBookCode',from.electronicBookCode);
  }
  if(uses('payroll')){
    if(from.payrollPack&&!active('payroll',from.payrollPack))notes.push('O pacote de folha do modelo não tem versão ativa e não será copiado.');
    else put('payrollPack',from.payrollPack);
    put('categoryCode',from.categoryCode);
    if(next.payrollPack===from.payrollPack)put('terminationCode',from.terminationCode);
  }
  if(uses('employer')){
    const own=employers.filter(e=>e.establishmentId===company.id);
    if(own.length===1)put('employerId',own[0]!.id,'cadastro');
  }
  if(uses('advance'))put('advancePercent',from.advancePercent);
  if(uses('accounts'))for(const key of accounts)if(!chart.length||chart.some(a=>a.code===from[key]))put(key,from[key]);
  return {company,preferences:next,changes,kept:[...new Set(kept)],notes};
}

/** Companies that can receive the model: same regime in the registration. */
export const sameRegime=(model:Company,companies:readonly Company[])=>
  model.regime?companies.filter(c=>c.id!==model.id&&c.regime===model.regime):[];

/** Starts with the company already open, when it is configured, or with the most complete one. */
export function bestModel(companies:readonly Company[],context:Context,openId?:string):Company|undefined{
  const able=companies.filter(c=>c.regime&&Object.keys(c.preferences).length);
  return able.find(c=>c.id===openId)??[...able].sort((a,b)=>pending(a,context).missing.length-pending(b,context).missing.length)[0];
}
