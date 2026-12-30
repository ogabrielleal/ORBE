import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {readRates} from '../update-iss.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),table=JSON.parse(readFileSync(root+'apps/web/public/fiscal/local-rates.json','utf8'));
test('tabela tem os 27 estados e os 417 municípios da Bahia, todos com fonte',()=>{
  assert.equal(new Set(table.icms.map(x=>x.state)).size,27);
  for(const x of table.icms)assert.ok(x.basis&&/^https?:/.test(x.url)&&x.rates.length&&x.rates.every(r=>r.bps>=1200&&r.bps<=2500),x.state);
  const known=JSON.parse(readFileSync(root+'apps/web/public/fiscal/cities.json','utf8')).cities.filter(c=>c[2]==='BA').map(c=>c[0]);
  assert.deepEqual(table.iss.map(c=>c.ibge).sort(),known.sort());
  for(const c of table.iss)for(const bps of [c.generalBps,...c.items?.map(i=>i.bps)??[]])assert.ok(bps===null?c.level==='MISSING':bps>=200&&bps<=500,c.city);
});
test('municípios com lei lida trazem fonte e aviso de vigência',()=>{
  const law=table.iss.filter(c=>c.level==='LAW');
  assert.deepEqual(law.map(c=>c.city).sort((a,b)=>a.localeCompare(b,'pt-BR')),['Camaçari','Cruz das Almas','Eunápolis','Juazeiro','Porto Seguro','Salvador']);
  for(const c of law)assert.ok(c.law&&/^https:/.test(c.url)&&c.note&&c.generalBps,c.city);
  assert.equal(law.find(c=>c.city==='Camaçari').generalBps,300);
});
test('benefícios da Bahia citam o artigo e só NCM que existe na tabela atual',()=>{
  const {items,url}=table.icms.find(x=>x.state==='BA').benefits,codes=JSON.stringify(JSON.parse(readFileSync(root+'apps/web/public/fiscal/catalog.json','utf8'))).match(/"\d{8}"/g).map(c=>c.slice(1,-1));
  assert.match(url,/^https:/);
  for(const b of items){
    assert.ok(b.bps>=300&&b.bps<2050&&b.text&&/^art\. 26[68], /.test(b.basis),b.text);
    for(const prefix of [...b.ncm??[],...b.except??[]])assert.ok(codes.some(c=>c.startsWith(prefix)),prefix);
    for(const prefix of b.except??[])assert.ok(b.ncm.some(n=>prefix.startsWith(n)),prefix);
  }
});
test('rascunhos de 2027 estão de acordo com a tabela',()=>{
  const run=spawnSync(process.execPath,['scripts/build-2027-drafts.mjs','--check'],{cwd:root,encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  // The API refuses a source without HTTPS.
  for(const file of readdirSync(root+'docs/regras-2027'))if(file.endsWith('.json'))
    for(const source of JSON.parse(readFileSync(root+'docs/regras-2027/'+file,'utf8')).sourceReferences)assert.match(source.url,/^https:/,file);
});
test('planilha da NFS-e vira alíquota comum, exceções e lacunas',()=>{
  const head='codigo_ibge;uf;nome_municipio;codigo_servico;incidencia;aliquota;dt_ini;dt_fim\n';
  const row=(city,code,rate,start='2026-01-01T00:00:00',end='')=>[city,'BA','Cidade '+city,code,code,rate,start,end].join(';');
  const rates=readRates(head+[row(1,'01.01.01.000','5'),row(1,'01.02.01.000','5'),row(1,'08.01.01.000','3,5'),row(1,'08.01.02.000','5'),row(1,'09.01.01.000',''),
    row(1,'01.01.01.000','2','2020-01-01T00:00:00','2025-12-31T00:00:00'),row(2,'01.01.01.000','')].join('\n'),'BA','2026-12-30');
  assert.deepEqual(rates[0],{ibge:'1',city:'Cidade 1',generalBps:500,items:[{bps:350,codes:['8.01']},{bps:500,codes:['8.01']}],gaps:['9.01'],level:'REGISTRY',checkedAt:'2026-12-30'});
  assert.deepEqual([rates[1].generalBps,rates[1].level],[null,'MISSING']);
  assert.throws(()=>readRates('outra;coluna\n','BA','2026-12-30'),/formato/);
});
