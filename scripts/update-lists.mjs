// Rebuilds the local lists of banks (Banco Central, STR participants) and activities (IBGE, CNAE subclasses).
// Review the difference before publishing.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

const sources={
  banks:'https://www.bcb.gov.br/content/estabilidadefinanceira/str1/ParticipantesSTR.csv',
  activities:'https://servicodados.ibge.gov.br/api/v2/cnae/subclasses'
};
async function get(url){
  const response=await fetch(url,{signal:AbortSignal.timeout(60000)});
  assert.equal(response.status,200,'Fonte indisponível: '+url);
  return new TextDecoder().decode(await response.arrayBuffer());
}
// Fields may be quoted and contain commas.
const cells=line=>[...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m=>(m[1]?.replaceAll('""','"')??m[2]).trim());
const save=(path,source,data)=>writeFileSync(new URL('../apps/web/public/'+path,import.meta.url),
  JSON.stringify({source,checkedAt:new Date().toISOString().slice(0,10),...data})+'\n');

const [bankFile,activityFile]=await Promise.all([get(sources.banks),get(sources.activities)]);
const [head,...lines]=bankFile.replace(/^\ufeff/,'').split(/\r?\n/).filter(Boolean).map(cells);
assert.deepEqual([head[1],head[2],head[5]],['Nome_Reduzido','Número_Código','Nome_Extenso'],'O arquivo do Banco Central mudou de formato');
const banks=lines.filter(r=>/^\d{3}$/.test(r[2])).map(r=>[r[2],r[5],r[1]]).sort((a,b)=>a[0].localeCompare(b[0]));
assert.ok(banks.length>200&&banks.every(b=>b[1]),'Lista de bancos incompleta');
assert.equal(new Set(banks.map(b=>b[0])).size,banks.length);
save('finance/banks.json',sources.banks,{banks});

const activities=JSON.parse(activityFile).map(a=>[a.id,a.descricao]).sort((a,b)=>a[0].localeCompare(b[0]));
assert.ok(activities.length>=1300&&activities.every(([code,name])=>/^\d{7}$/.test(code)&&name),'Lista de CNAE incompleta');
assert.equal(new Set(activities.map(a=>a[0])).size,activities.length);
save('fiscal/cnae.json',sources.activities,{activities});
console.log(banks.length,'bancos e',activities.length,'atividades gravados');
