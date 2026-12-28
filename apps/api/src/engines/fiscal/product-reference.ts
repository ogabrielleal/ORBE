import {readFile} from 'node:fs/promises';
import {BadRequestException,ConflictException} from '@nestjs/common';

type Interval={start:string;end:string|null};
type Reference={
  names:[string,string,string,string,string][];
  list:(Interval&{code:string;models:string[];law:string})[];
};
type Index={ncm:Map<string,Interval>;classes:Map<string,Reference['list'][number]>};
let cache:Promise<Index>|undefined;
async function load():Promise<Index>{
  const file=new URL('../../../../web/public/fiscal/catalog.json',import.meta.url);
  const data:Reference=JSON.parse(await readFile(file,'utf8'));
  const ncm=new Map<string,Interval>();
  for(const [code,,,start,end] of data.names)if(code.length===8)ncm.set(code,{start,end});
  return {ncm,classes:new Map(data.list.map(c=>[c.code,c]))};
}
export async function checkOfficialProducts(day:string,products:{match:{ncm?:string;taxClass?:string;reformCst?:string};sourceUrl:string}[]){
  const data=await (cache??=load()).catch(()=>{
    cache=undefined;
    throw new ConflictException('Tabela oficial indisponível. Confira a instalação do catálogo fiscal.');
  });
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
