import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {currentVersion,fixedOptions,policyHours,savedValues,sourceOf} from '../lib/admin-lists.ts';
import {activityChoices,bankChoices,searchChoices} from '../lib/choices.ts';
import {locked,mismatched,readItems,readPairs,repeated,writeItems,writePairs} from '../lib/data-fields.ts';

const file=path=>JSON.parse(readFileSync(new URL('../public/'+path,import.meta.url),'utf8'));

test('linhas preservam o que já estava salvo',()=>{
  const saved='{"nome":"Matriz","dias":5,"ativo":true,"detalhe":{"a":[1]},"vazio":null}';
  const rows=readPairs(saved);
  assert.equal(writePairs(rows),saved);
  assert.deepEqual(rows.map(locked),[false,false,false,true,false]);
  const edited=rows.map(r=>r.key==='dias'?{...r,text:'7'}:r.key==='ativo'?{...r,text:'false'}:r.key==='nome'?{...r,text:'10'}:r);
  assert.deepEqual(JSON.parse(writePairs(edited)),{nome:'10',dias:7,ativo:false,detalhe:{a:[1]},vazio:null});
  assert.equal(writePairs([]),'{}');
  assert.equal(writePairs([{key:' ',text:''},{key:' 01 ',text:'Loja'}]),'{"01":"Loja"}');
});
test('nome repetido é apontado nas duas linhas',()=>{
  const rows=[{key:'a',text:'1'},{key:'a ',text:'2'},{key:'',text:''},{key:'',text:''}];
  assert.deepEqual(rows.map((_,i)=>repeated(rows,i)),[true,true,false,false]);
});
test('listas mantêm registros estruturados e ignoram linhas em branco',()=>{
  const rows=readItems('["6201501",{"uf":"SP","numero":"1"}]');
  assert.equal(writeItems([...rows,{text:'  '},{text:' nova '}]),'["6201501",{"uf":"SP","numero":"1"},"nova"]');
  assert.equal(writeItems([]),'[]');
});
test('formato diferente do esperado não é convertido',()=>{
  assert.equal(mismatched('{"a":1}',true),true);
  assert.equal(mismatched('["a"]',false),true);
  assert.equal(mismatched('não é JSON',true),true);
  assert.deepEqual(['','[]'].map(v=>mismatched(v,true)),[false,false]);
});
test('prazo de atendimento altera só o próprio valor',()=>{
  assert.equal(policyHours('{"defaultHours":48,"outro":1}'),'48');
  assert.deepEqual(JSON.parse(policyHours('{"defaultHours":48,"outro":1}','24')),{outro:1,defaultHours:24});
  assert.deepEqual(JSON.parse(policyHours('','')),{});
});
test('campos dependentes pedem o projeto e filtram pelo contexto',()=>{
  assert.equal(sourceOf('checklistItemId',{tab:'Onboarding',op:'checklist',form:{}}).needs,'projectId');
  assert.match(sourceOf('batchId',{tab:'Onboarding',op:'batchStatus',form:{projectId:'p1'}}).path,/projects\/p1\/migration-batches$/);
  const rows=[{id:'1',title:'A',stage:'won',lead_id:'x'},{id:'2',title:'B',stage:'won',lead_id:'y',converted_contract_id:'c'},{id:'3',title:'C',stage:'proposal',lead_id:'x'}];
  const ids=(op,form)=>sourceOf('opportunityId',{tab:'CRM',op,form}).choices(rows).map(c=>c.value);
  assert.deepEqual(ids('convert',{}),['1']);
  assert.deepEqual(ids('proposal',{leadId:'x'}),['1','3']);
  assert.equal(sourceOf('title',{tab:'CRM',op:'lead',form:{}}),undefined);
});
test('situações seguem o que a API aceita em cada ação',()=>{
  const codes=(tab,op)=>fixedOptions('status',{tab,op,form:{}}).map(([code])=>code);
  assert.deepEqual(codes('Onboarding','projectStatus'),['planning','collecting','configuration','pilot','blocked','cancelled']);
  assert.deepEqual(codes('Onboarding','batchStatus'),['validating','validated','importing','completed','failed']);
  assert.deepEqual(codes('Usuários','status'),['active','suspended','revoked']);
  const members=[{id:'u',roles:['orbe-analyst'],departments:['FISCAL']}],form={userId:'u'};
  assert.deepEqual(fixedOptions('roleCode',{tab:'Usuários',op:'revokeRole',form},members),[['orbe-analyst','Análise']]);
  assert.equal(fixedOptions('roleCode',{tab:'Usuários',op:'assign',form},members).length,5);
});
test('perfil salvo volta ao formulário sem perder dados',()=>{
  const versions=[{effective_from:'2027-01-01',tax_regime_code:'REAL'},{effective_from:'2026-01-01',tax_regime_code:'SIMPLES',cnaes:['6201501'],state_registrations:[],municipal_registrations:[],effective_to:null}];
  const row=currentVersion(versions,'2026-12-29');
  assert.equal(row.tax_regime_code,'SIMPLES');
  assert.deepEqual(savedValues('tax',row),{taxRegimeCode:'SIMPLES',cnaes:'["6201501"]',stateRegistrations:'[]',municipalRegistrations:'[]',effectiveFrom:'2026-01-01',effectiveTo:''});
  assert.equal(currentVersion([],'2026-12-29'),null);
  assert.deepEqual(savedValues('tax',null),{});
});
test('checklist devolve o prazo no mesmo dia',()=>{
  assert.deepEqual(savedValues('checklist',{status:'pending',dueAt:'2027-01-15',assignedUserId:null,evidenceDocumentId:null,notes:null}),
    {status:'pending',assignedUserId:'',dueAt:'2027-01-15',evidenceDocumentId:'',notes:''});
});
test('listas oficiais de bancos e CNAE são pesquisáveis',()=>{
  const banks=bankChoices(file('finance/banks.json').banks),activities=activityChoices(file('fiscal/cnae.json').activities);
  assert.equal(searchChoices(banks,'001')[0].value,'001');
  assert.ok(searchChoices(banks,'bco do brasil').some(b=>b.value==='001'));
  assert.ok(searchChoices(banks,'itau').some(b=>b.value==='341'));
  assert.ok(banks.every(b=>b.text.slice(3,6)===' · '&&b.text.length>6));
  assert.equal(searchChoices(activities,'6201-5/01')[0].value,'6201501');
  assert.equal(activities.length,new Set(activities.map(a=>a.value)).size);
});
