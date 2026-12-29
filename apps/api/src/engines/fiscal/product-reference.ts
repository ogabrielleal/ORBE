import {readFile} from 'node:fs/promises';
import {BadRequestException,ConflictException} from '@nestjs/common';
import {describe,shortens,type Terms} from './abbreviations.js';

type Interval={start:string;end:string|null};
type Reference={
  names:[string,string,string,string,string][];
  list:(Interval&{code:string;models:string[];law:string;annex?:string|number|null})[];
};
type Label=Interval&{code:string;description:string;act:string};
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
type Codes={cfop:Record<string,string>;cest:Record<string,[string[],string]>};
type Index={labels:Map<string,Label[]>;ncm:Map<string,Interval>;classes:Map<string,Reference['list'][number]>;
  cfop?:Map<string,string>;cest?:Map<string,{ncm:string[];description:string}>;words?:{names:(Label&{size:number})[];at:Map<string,number[]>;sorted:string[]}};
let cache:Promise<Index>|undefined;
async function load():Promise<Index>{
  const file=new URL('../../../../web/public/fiscal/catalog.json',import.meta.url);
  const data:Reference=JSON.parse(await readFile(file,'utf8'));
  const codes:Codes=JSON.parse(await readFile(new URL('../../../../web/public/fiscal/codes.json',import.meta.url),'utf8'));
  const names:(Label&{size:number})[]=[],at=new Map<string,number[]>();
  for(const [code,label,act,start,end] of data.names){
    // The words after an exception describe what the code does not cover.
    const description=label.split(/\b(?:exceto|excluíd|excluindo|com exclusão)/i)[0]!;
    const {core}=describe(description);
    if(!start||core.size<2)continue;
    for(const word of core){
      if(!at.has(word))at.set(word,[]);
      at.get(word)!.push(names.length);
    }
    names.push({code,description:label,act,start,end,size:core.size});
  }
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
  return {labels,ncm,classes:new Map(data.list.map(c=>[c.code,c])),cfop:new Map(Object.entries(codes.cfop)),
    cest:new Map(Object.entries(codes.cest).map(([code,[list,description]])=>[code,{ncm:list,description}])),
    words:{names,at,sorted:[...at.keys()].sort()}};
}
// Official names that contain every word of the description. Only the closest names count, and only when they share a chapter.
export function termsChapter(index:Index,{core}:Terms,day:string){
  if(!index.words||core.size<2)return undefined;
  const {names,at,sorted}=index.words;
  let found:Set<number>|undefined;
  for(const word of core){
    const hits=new Set(at.get(word));
    if(!hits.size){
      let low=0,high=sorted.length;
      while(low<high){const mid=(low+high)>>1;if(sorted[mid]!<word)low=mid+1;else high=mid;}
      for(;sorted[low]?.startsWith(word);low++)if(shortens(word,sorted[low]!))for(const n of at.get(sorted[low]!)!)hits.add(n);
    }
    found=found?new Set([...found].filter(n=>hits.has(n))):hits;
    if(!found.size)return undefined;
  }
  const hits=[...found!].map(n=>names[n]!).filter(n=>n.start<=day&&(!n.end||day<=n.end)&&core.size/n.size>=.5);
  const closest=Math.min(...hits.map(n=>n.size));
  const best=hits.filter(n=>n.size===closest);
  const chapters=new Set(best.map(n=>n.code.slice(0,2)));
  return chapters.size===1?{chapter:[...chapters][0]!,description:best[0]!.description}:undefined;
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
