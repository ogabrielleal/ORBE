import test from 'node:test';
import assert from 'node:assert/strict';
import { initialList, listPage, matchesSearch, searchTerm, sortValueOf } from '../lib/record-list.ts';
import { displayDate, displayValue } from '../lib/display-labels.ts';

test('busca por palavras em qualquer ordem, com e sem acentos',()=>{
  assert.equal(searchTerm(null),'');
  assert.equal(matchesSearch('SÃO PAULO · férias e 13º',' ferias   sao '),true);
  assert.equal(matchesSearch('Apuração de ICMS','icms são'),false);
  assert.equal(matchesSearch('',' '),true);
});

const rows=Object.freeze(Array.from({length:22},(_,i)=>Object.freeze({
  name:'Escritório '+(i+1),status:i%2?'Em revisão':'Aprovado',balance:i-12
})));
const byName=row=>row.name;
const byStatus=row=>row.status;

test('a paginação mantém os registros de origem ao combinar filtro e ordenação',()=>{
  const state={...initialList,choice:'Em revisão',query:'escritorio',descending:true};
  const result=listPage(rows,state,byName,byStatus,byName);
  assert.deepEqual(result.choices,['Aprovado','Em revisão']);
  assert.equal(result.count,11);
  assert.equal(result.shown.length,10);
  assert.equal(result.shown[0].row,rows[21]);
  assert.equal(result.shown[0].index,21);
  assert.equal(result.shown[6].row,rows[9]);
  const next=listPage(rows,{...state,page:1},byName,byStatus,byName);
  assert.equal(next.shown.length,1);
  assert.equal(next.shown[0].row,rows[1]);
  assert.equal(rows[0].name,'Escritório 1');
});

test('ordena valores numéricos negativos e lida com listas menores e sem resultados',()=>{
  assert.equal(listPage(rows,initialList,byName,undefined,r=>r.balance).shown[0].row.balance,-12);
  const state={...initialList,choice:'Encerrado',page:20};
  const end=listPage(rows,state,byName,byStatus);
  assert.equal(end.choice,'');
  assert.equal(end.page,2);
  assert.equal(end.shown.length,2);
  assert.equal(listPage(rows.slice(0,1),state,byName,byStatus).page,0);
  const none=listPage(rows,{...state,query:'fulano'},byName,byStatus);
  assert.equal(none.page,0);
  assert.equal(none.count,0);
  assert.deepEqual(none.shown,[]);
  assert.deepEqual(listPage([],state,byName).choices,[]);
});

test('rótulos e datas em português preservam identificadores e campos literais',()=>{
  assert.equal(displayValue('severity','high'),'Alta');
  assert.equal(displayValue('priority','normal'),'Normal');
  assert.equal(displayValue('id','high'),'high');
  assert.equal(displayValue('dueDate','2026-01-02'),'02/01/2026');
  assert.equal(displayValue('created_at','2026-02-04T13:20:00'),'04/02/2026, 13:20');
  assert.equal(displayValue('createdAt','pendente'),'pendente');
  assert.equal(displayValue('note','2026-01-02'),'2026-01-02');
});

test('vencimentos e valores de faturas seguem a ordem cronológica e monetária',()=>{
  assert.equal(displayDate('2026-03-01'),'01/03/2026');
  assert.equal(sortValueOf('createdAt','2026-03-01T10:00:00Z','01/03/2026'),Date.parse('2026-03-01T10:00:00Z'));
  assert.ok(sortValueOf('period',null,'31/01/2026 – 05/02/2026')<sortValueOf('period',null,'01/03/2026 – 15/03/2026'));
  assert.equal(sortValueOf('total',null,'R$ 1.204,90'),120490);
  assert.equal(sortValueOf('amount_cents','-5050','-R$ 50,50'),-5050);
});
