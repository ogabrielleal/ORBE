import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { briefColumns, detailKeys, listKeys, reportColumns, sameRecord, toneOf } from '../lib/list-columns.ts';

test('a lista traz os campos principais e o popup mantém os demais',()=>{
  const rows=[{id:'1',ticketCode:'CH-1',subject:'Dúvida',description:'Texto longo',priority:'high',assigneeId:'u1',status:'open',createdAt:'2026-01-01',sla:{hours:4}}];
  const keys=listKeys(rows);
  assert.ok(keys.length<=5);
  for(const key of ['ticketCode','subject','status'])assert.ok(keys.includes(key),key);
  for(const key of ['id','assigneeId','sla'])assert.ok(!keys.includes(key),key);
  assert.equal(keys.at(-1),'status');
  assert.deepEqual(detailKeys(rows),Object.keys(rows[0]));
});

test('campos sensíveis não chegam à lista nem ao popup',()=>{
  const row={name:'A',cpfCiphertext:'x',cpfBlindIndex:'x',password_hash:'x',secretReference:'x',accessToken:'x',cpfLast4:'0000'};
  assert.deepEqual(detailKeys([row]),['name','cpfLast4']);
  assert.deepEqual(listKeys([row]),['name','cpfLast4']);
});

test('a mesma coluna em dois formatos aparece uma vez',()=>{
  assert.deepEqual(detailKeys([{ticket_code:'CH-1',ticketCode:'CH-1',status:'open'}]),['ticket_code','status']);
});

test('registros só com identificador ainda têm coluna na lista',()=>{
  assert.deepEqual(listKeys([{id:'1'}]),['id']);
  assert.deepEqual(listKeys([]),[]);
});

test('o popup acompanha o registro e não a posição',()=>{
  assert.ok(sameRecord({id:1,status:'a'},{id:1,status:'b'}));
  assert.ok(!sameRecord({id:1},{id:2}));
  assert.ok(!sameRecord({id:1},undefined));
  assert.ok(sameRecord({code:'x'},{code:'x'}));
});

test('relatórios curtos exibem tudo e os longos usam o resumo',()=>{
  assert.deepEqual(briefColumns('employers',['Código','Situação']),[0,1]);
  assert.deepEqual(briefColumns('desconhecido',['a','b','c','d','e','f','g']),[0,1,2,3,6]);
  assert.deepEqual(briefColumns('portfolio',['Empresa','CNPJ','Postados','Débitos','Créditos','Pendentes']),[0,2,3,4,5]);
});

test('os nomes do resumo existem nas colunas dos relatórios',()=>{
  const source=['reports.tsx','fiscal-books.ts','personnel-books.ts']
    .map(file=>readFileSync(new URL('../app/departments/operations/'+file,import.meta.url),'utf8')).join('\n');
  const columns=new Set([...source.matchAll(/'([^'\n]*\|[^'\n]*)'/g)].flatMap(match=>match[1].split('|')));
  for(const [id,names] of Object.entries(reportColumns))for(const name of names)
    assert.ok(columns.has(name),id+' · '+name);
});

test('as situações usam a cor correspondente',()=>{
  for(const [text,tone] of [['Validado','good'],['Sem alertas','good'],['Em revisão','wait'],['2 pontos a conferir','wait'],
    ['Cancelado','bad'],['Divergência','bad'],['Inativo','plain'],['Faltam 3 itens','wait'],['Completa','good'],['Sem base','plain']])assert.equal(toneOf(text),tone,text);
});
