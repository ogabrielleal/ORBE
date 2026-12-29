import type { Choice } from './choices';

export type Prefs=Record<string,string>;
export type Pack={code:string;name:string;department:string;regime:string|null;jurisdictionType:string|null;jurisdictionCode:string|null;
  rules:{code:string;tax:string|null}[];terminations:string[];validTo?:string|null};
type Found={value:string;source:string;count:number};
export type Suggestions={
  company:{city:string|null;state:string|null;stateRegistration:string|null;municipalRegistration:string|null;regime:string|null};
  canEditCompany:boolean;notes:number;unread:number;
  found:Record<'city'|'state'|'stateRegistration'|'municipalRegistration'|'regime'|'incidence',Found[]>;
};
export type SetupRow={
  key:string;target:'preferences'|'company';label:string;current:string;
  choices:(Choice&{source:string})[];
  /** Empty when a person has to choose. */
  value:string;selected:boolean;note?:string;
};

/** The pack defines regime and jurisdiction. Rule and tax are kept only when they exist in the new pack. */
export function withPack(draft:Prefs,pack?:Pack,code=pack?.code??''):Prefs{
  const next:Prefs={...draft,fiscalPack:code};
  if(!pack)return next;
  if(pack.regime)next.regimeCode=pack.regime;
  if(pack.jurisdictionCode&&['FEDERAL','STATE','MUNICIPAL'].includes(pack.jurisdictionType??'')){
    next.jurisdictionType=pack.jurisdictionType!;next.jurisdictionCode=pack.jurisdictionCode;
  }
  const rules=[...new Set(pack.rules.map(r=>r.code))],taxes=[...new Set(pack.rules.flatMap(r=>r.tax?[r.tax]:[]))];
  if(!rules.includes(next.ruleCode??''))next.ruleCode=rules.length===1?rules[0]!:'';
  if(!taxes.includes(next.taxCode??''))next.taxCode=taxes.length===1?taxes[0]!:'';
  return next;
}

export function setupRows(data:Suggestions,draft:Prefs,packs:readonly Pack[],cityName:(code:string)=>string):SetupRow[]{
  const {found,company}=data,rows:SetupRow[]=[];
  function add(target:SetupRow['target'],key:string,label:string,current:string,choices:SetupRow['choices'],note?:string,confirm=false){
    if(!choices.length)return;
    const value=choices.length===1&&!confirm?choices[0]!.value:'';
    rows.push({key,target,label,current,choices,value,selected:!!value&&!current&&!note,note});
  }
  const list=(items:Found[],text:(value:string)=>string=v=>v)=>items.map(f=>({value:f.value,text:text(f.value),
    source:f.source+(f.count>1?' e mais '+(f.count-1):'')}));
  const registered=(value:string|null,text:(value:string)=>string=v=>v)=>value?[{value,text:text(value),source:'Cadastro da empresa'}]:[];
  const differ='As notas trazem valores diferentes. Escolha o correto.';
  const pick=(fromNotes:SetupRow['choices'],...others:SetupRow['choices'][])=>[fromNotes,...others].find(group=>group.length)??[];

  const noted=[...new Set(found.regime.map(f=>f.value))],own=company.regime??'';
  const normal=['REAL','PRESUMIDO'].includes(own);
  let regimes=noted.length?noted.flatMap(r=>r!=='NORMAL'?[r]:normal?[own]:['REAL','PRESUMIDO']):own?[own]:[];
  let warning:string|undefined,confirm=false;
  if(noted.length>1){warning='As notas indicam regimes diferentes. Escolha o pacote do regime atual.';confirm=true;}
  else if(noted.length&&own&&!regimes.includes(own)){
    warning='O regime das notas diverge do cadastro da empresa. Confira antes de escolher.';confirm=true;regimes=[...regimes,own];
  }else if(regimes.some(r=>['REAL','PRESUMIDO'].includes(r))){
    warning='A nota não distingue Lucro Real de Presumido. Confirme com a opção da empresa.';
  }
  const source=found.regime.length?list(found.regime)[0]!.source:'Cadastro da empresa';
  add('preferences','fiscalPack','Pacote fiscal',draft.fiscalPack??'',packs.filter(p=>p.department==='fiscal'&&p.regime&&regimes.includes(p.regime))
    .map(p=>({value:p.code,text:p.name,source})),warning,confirm);

  const cities=pick(list(found.city,cityName),registered(company.city,cityName),list(found.incidence,cityName));
  add('preferences','issCity','Município do ISS',draft.issCity??'',cities,cities.length>1?differ:undefined);
  const states=pick(list(found.state),registered(company.state));
  add('preferences','electronicBookState','UF do livro eletrônico',draft.electronicBookState??'',states,states.length>1?differ:undefined);

  if(data.canEditCompany){
    const registration=[['municipalityCode','Município',found.city,company.city,cityName],
      ['stateRegistration','Inscrição estadual',found.stateRegistration,company.stateRegistration],
      ['municipalRegistration','Inscrição municipal',found.municipalRegistration,company.municipalRegistration]] as const;
    for(const [key,label,items,current,text] of registration)
      if(items.some(f=>f.value!==current))add('company',key,label,current??'',list(items,text),items.length>1?differ:undefined);
  }
  return rows;
}

/** Splits the confirmed rows into calculation defaults and registration data. */
export function confirmed(rows:readonly SetupRow[],draft:Prefs,packs:readonly Pack[]){
  const chosen=rows.filter(r=>r.selected&&r.value&&r.value!==r.current);
  let preferences=draft;
  const company:Prefs={};
  for(const row of chosen){
    if(row.target==='company')company[row.key]=row.value;
    else if(row.key==='fiscalPack')preferences=withPack(preferences,packs.find(p=>p.department==='fiscal'&&p.code===row.value),row.value);
    else preferences={...preferences,[row.key]:row.value};
  }
  return {preferences,company,count:chosen.length};
}
