export type Choice={value:string;text:string;hint?:string};
export type City=[code:string,name:string,state:string];

export const stateNames:Record<string,string>={AC:'Acre',AL:'Alagoas',AM:'Amazonas',AP:'Amapá',BA:'Bahia',CE:'Ceará',DF:'Distrito Federal',ES:'Espírito Santo',GO:'Goiás',
  MA:'Maranhão',MG:'Minas Gerais',MS:'Mato Grosso do Sul',MT:'Mato Grosso',PA:'Pará',PB:'Paraíba',PE:'Pernambuco',PI:'Piauí',PR:'Paraná',RJ:'Rio de Janeiro',
  RN:'Rio Grande do Norte',RO:'Rondônia',RR:'Roraima',RS:'Rio Grande do Sul',SC:'Santa Catarina',SE:'Sergipe',SP:'São Paulo',TO:'Tocantins'};
export const stateChoices:Choice[]=Object.entries(stateNames).map(([value,name])=>({value,text:value+' · '+name}));
export const regimeNames:Record<string,string>={SIMPLES:'Simples Nacional',MEI:'MEI',PRESUMIDO:'Lucro Presumido',REAL:'Lucro Real'};
export const regimeChoices:Choice[]=Object.entries(regimeNames).map(([value,text])=>({value,text}));

const plain=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

/** Every typed word must appear in the text or in the code. Entries that start with the search come first. */
export function searchChoices(options:readonly Choice[],query:string,limit=40):Choice[]{
  const wanted=plain(query).trim();
  if(!wanted)return options.slice(0,limit);
  const words=wanted.split(/[\s/]+/).filter(Boolean),first:Choice[]=[],rest:Choice[]=[];
  for(const option of options){
    const text=plain(option.text),more=plain(option.hint??'');
    if(!words.every(word=>text.includes(word)||more.includes(word)||option.value.toLowerCase().includes(word)))continue;
    if(text.startsWith(words[0]!)||option.value.toLowerCase().startsWith(wanted))first.push(option);else rest.push(option);
    if(first.length>=limit)break;
  }
  return [...first,...rest].slice(0,limit);
}

export const cityChoices=(cities:readonly City[]):Choice[]=>cities.map(([value,name,state])=>({value,text:name+'/'+state,hint:value}));

export const bankChoices=(banks:readonly [code:string,name:string,short:string][]):Choice[]=>banks.map(([value,name,short])=>({value,text:value+' · '+name,...(plain(short)===plain(name)?{}:{hint:short})}));
export const activityChoices=(list:readonly [code:string,name:string][]):Choice[]=>list.map(([value,name])=>({value,text:value.replace(/(\d{4})(\d)(\d{2})/,'$1-$2/$3')+' · '+name}));

// Local copies of official lists, rebuilt by scripts/update-cities.mjs and scripts/update-lists.mjs.
const localLists={
  cities:{path:'/fiscal/cities.json',read:(data:any)=>cityChoices(data.cities)},
  banks:{path:'/finance/banks.json',read:(data:any)=>bankChoices(data.banks)},
  activities:{path:'/fiscal/cnae.json',read:(data:any)=>activityChoices(data.activities)}
};
export type LocalList=keyof typeof localLists;
const pending:Partial<Record<LocalList,Promise<Choice[]>>>={};
/** Downloaded once. A failed download can be tried again. */
export function loadList(name:LocalList):Promise<Choice[]>{
  const {path,read}=localLists[name];
  return pending[name]??=fetch(path).then(async response=>{
    if(!response.ok)throw Error('Lista indisponível.');
    return read(await response.json());
  }).catch(error=>{delete pending[name];throw error;});
}
