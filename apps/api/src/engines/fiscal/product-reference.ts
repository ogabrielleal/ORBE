import {readFile} from 'node:fs/promises';
import {BadRequestException,ConflictException} from '@nestjs/common';

type Interval={start:string;end:string|null};
type Reference={
  names:[string,string,string,string,string][];
  list:(Interval&{code:string;models:string[];law:string})[];
};
type Label=Interval&{code:string;description:string;act:string};
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
type Index={labels:Map<string,Label[]>;ncm:Map<string,Interval>;classes:Map<string,Reference['list'][number]>};
let cache:Promise<Index>|undefined;
async function load():Promise<Index>{
  const file=new URL('../../../../web/public/fiscal/catalog.json',import.meta.url);
  const data:Reference=JSON.parse(await readFile(file,'utf8'));
  const ncm=new Map<string,Interval>();
  const labels=new Map<string,Label[]>();
  for(const [code,description,act,start,end] of data.names)if(code.length===8){
    ncm.set(code,{start,end});
    const key=normalize(description);
    const terms=key.split(' ').filter(w=>w.length>=4);
    if(!act||new Set(terms).size<2||terms.some(w=>['outros','outras','partes','exceto','exclusivamente'].includes(w)))continue;
    if(!labels.has(key))labels.set(key,[]);
    labels.get(key)!.push({code,description,act,start,end});
  }
  return {labels,ncm,classes:new Map(data.list.map(c=>[c.code,c]))};
}
export function ncmByName(index:Index,description:string,day:string){
  return (index.labels.get(normalize(description))??[]).filter(r=>r.start<=day&&(!r.end||day<=r.end));
}
export async function productIndex(){
  return (cache??=load()).catch(()=>{
    cache=undefined;
    throw new ConflictException('Tabela oficial indisponível. Confira a instalação do catálogo fiscal.');
  });
}
export async function checkOfficialProducts(day:string,products:{match:{ncm?:string;taxClass?:string;reformCst?:string};sourceUrl:string}[]){
  const data=await productIndex();
  const active=(row?:Interval)=>row&&row.start<=day&&(!row.end||row.end>=day);
  for(const [index,{match,sourceUrl}] of products.entries()){
    if(!active(data.ncm.get(match.ncm??'')))
      throw new BadRequestException('Produto '+(index+1)+' sem NCM vigente na tabela local.');
    if(match.taxClass||match.reformCst){
      const row=data.classes.get(match.taxClass??'');
      if(!row||!active(row)||!row.models.includes('NFE')||row.code.slice(0,3)!==match.reformCst||row.law!==sourceUrl)
        throw new BadRequestException('Confira CST, cClassTrib, vigência para NF-e e fonte do produto '+(index+1)+'.');
    }else if(sourceUrl!=='https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico'){
      throw new BadRequestException('Confira a referência da NCM no Classif.');
    }
  }
}
