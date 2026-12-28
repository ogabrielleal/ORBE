export type Ncm={code:string;label:string;path:string;act:string;start:string;end:string;search:string};
export type ClassTax={code:string;name:string;law:string;start:string;end:string|null;models:string[];published:string;annex:number|null};
type Raw={stamp:string;act:string;names:[string,string,string?,string?,string?][];list:ClassTax[]};
export const ncmSource='https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico';
export const classSource='https://dfe-portal.svrs.rs.gov.br/CFF/ClassificacaoTributaria';
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function indexCatalog(raw:Raw){
  const names=new Map(raw.names.map(([code,label])=>[code,label]));
  const products:Ncm[]=[];
  for(const [code,label,act,start,end] of raw.names){
    if(code.length!==8||!act||!start||!end)continue;
    const path=[2,4,5,6,7].map(n=>names.get(code.slice(0,n))).filter(Boolean).join(' › ');
    products.push({code,label,path,act,start,end,search:normalize(path+' '+label)});
  }
  if(!products.length||!raw.list.length)throw Error('Catálogo incompleto.');
  return {products,classes:raw.list,stamp:raw.stamp,act:raw.act};
}
export type Catalog=ReturnType<typeof indexCatalog>;
let cache:Promise<Catalog>|undefined;
export function loadCatalog(){
  return cache??=fetch('/fiscal/catalog.json',{cache:'no-cache'}).then(async res=>{
    if(!res.ok)throw Error('Catálogo indisponível.');
    return indexCatalog(await res.json());
  }).catch(e=>{cache=undefined;throw e;});
}
export function searchCatalog(data:Catalog,query:string,tab:'ncm'|'class'){
  const code=query.replace(/[.\s-]/g,'');
  const words=normalize(query).split(' ').filter(Boolean);
  const rows=tab==='ncm'?data.products:data.classes;
  return rows.filter(row=>/^\d+$/.test(code)?row.code.startsWith(code):
    words.every(w=>('search' in row?row.search:normalize(row.name)).includes(w)));
}
export function available(row:Ncm|ClassTax,day:string,model?:string){
  return row.start<=day&&(!row.end||row.end>=day)&&
    (!model||!('models' in row)||row.models.includes(model));
}
export function displayNcm(code:string){return code.replace(/^(\d{4})(\d\d)(\d\d)$/,'$1.$2.$3');}

