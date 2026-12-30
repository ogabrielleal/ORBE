// Rebuilds the ISS table of the cities from the public spreadsheet of the national NFS-e system.
// 1. Download "Alíquotas de ISSQN cadastradas na plataforma" at https://www.gov.br/nfse/pt-br/biblioteca/aliquotas and extract it.
// 2. node scripts/update-iss.mjs path/to/BA.csv
// Rows read from a law or from another source stay as they are. Review the difference in Git before using it.
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';

/** The spreadsheet has one row for each national service code. Blank rates and missing codes are gaps, never the general rate. */
export function readRates(csv,state,day){
  const [head,...lines]=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  if(head!=='codigo_ibge;uf;nome_municipio;codigo_servico;incidencia;aliquota;dt_ini;dt_fim')throw Error('A planilha mudou de formato. Confira as colunas.');
  const cities=new Map(),every=new Set();
  for(const line of lines){
    const [ibge,uf,city,service,,rate,start,end]=line.split(';');
    if(uf!==state)continue;
    const code=Number(service.slice(0,2))+'.'+service.slice(3,5);
    every.add(code);
    if(!cities.has(ibge))cities.set(ibge,{ibge,city,codes:new Map(),count:new Map()});
    if(!rate||start.slice(0,10)>day||(end&&end.slice(0,10)<day))continue;
    const bps=Math.round(Number(rate.replace(',','.'))*100),own=cities.get(ibge);
    if(!Number.isSafeInteger(bps)||bps<0||bps>10000)throw Error('Alíquota inválida em '+city+': '+rate);
    if(!own.codes.has(code))own.codes.set(code,new Set());
    own.codes.get(code).add(bps);
    own.count.set(bps,(own.count.get(bps)??0)+1);
  }
  const order=(a,b)=>Number(a.split('.')[0])-Number(b.split('.')[0])||a.localeCompare(b);
  return [...cities.values()].map(({ibge,city,codes,count})=>{
    // The spreadsheet does not name a general rate. The most frequent one stands for it.
    const generalBps=[...count].sort((a,b)=>b[1]-a[1])[0]?.[0]??null,groups=new Map();
    for(const [code,rates] of codes)if(rates.size>1||!rates.has(generalBps))
      for(const bps of rates)groups.set(bps,[...groups.get(bps)??[],code]);
    const gaps=[...every].filter(code=>!codes.has(code)).sort(order);
    return {ibge,city,generalBps,...(groups.size?{items:[...groups].sort((a,b)=>a[0]-b[0]).map(([bps,list])=>({bps,codes:list.sort(order)}))}:{}),
      ...(gaps.length?{gaps}:{}),level:generalBps===null?'MISSING':'REGISTRY',checkedAt:day};
  });
}
export function writeTable(path,table){
  const {icms,iss,...rest}=table,rows=list=>'[\n'+list.map(x=>JSON.stringify(x)).join(',\n')+'\n]';
  writeFileSync(path,JSON.stringify(rest).slice(0,-1)+',\n"icms":'+rows(icms)+',\n"iss":'+rows(iss)+'}\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [file,state='BA']=process.argv.slice(2);
  if(!file)throw Error('Informe o caminho da planilha, por exemplo BA.csv.');
  const path=fileURLToPath(new URL('../apps/web/public/fiscal/local-rates.json',import.meta.url)),table=JSON.parse(readFileSync(path,'utf8'));
  const day=new Date().toLocaleDateString('sv-SE'),fresh=readRates(readFileSync(file,'utf8'),state,day);
  if(!fresh.length)throw Error('Nenhum município de '+state+' na planilha.');
  const read=new Set(fresh.filter(c=>c.generalBps!==null).map(c=>c.ibge));
  const kept=table.iss.filter(c=>['LAW','THIRD_PARTY'].includes(c.level)||!read.has(c.ibge)&&!fresh.some(f=>f.ibge===c.ibge)),fixed=new Set(kept.map(c=>c.ibge));
  const before=new Map(table.iss.map(c=>[c.ibge,JSON.stringify([c.generalBps,c.items])]));
  const notes=new Map(table.iss.map(c=>[c.ibge,c.note]));
  // Notes about a difference between the registry and the law stay until somebody reviews them.
  const used=fresh.filter(c=>!fixed.has(c.ibge)).map(c=>notes.get(c.ibge)?{...c,note:notes.get(c.ibge)}:c);
  table.iss=[...kept,...used].sort((a,b)=>a.city.localeCompare(b.city,'pt-BR'));
  table.issSource={title:'Alíquotas de ISSQN cadastradas na plataforma da NFS-e nacional',url:'https://www.gov.br/nfse/pt-br/biblioteca/aliquotas',checkedAt:day};
  writeTable(path,table);
  console.log(table.iss.length+' municípios. '+used.filter(c=>before.get(c.ibge)!==JSON.stringify([c.generalBps,c.items])).length+' mudaram, '+kept.length+' mantidos de outra fonte.');
}
