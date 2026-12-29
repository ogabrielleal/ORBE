import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layouts,pendingStaff,readPeriodFiles} from '../lib/period-input.ts';
import {guideItem,inspectCodes} from '../lib/fiscal-guidance.ts';
const data={company:{cnpj:'123'},competence:'2026-05',staff:[{id:'e',code:'003',category:'CLT',status:'active',employerId:'a'}],
  chart:[{accountCode:'1',active:true},{accountCode:'2',active:true}]};
function parse(kind,text){
  return readPeriodFiles(kind,[{name:'a.csv',text:layouts[kind]+'\n'+text}],data,{accountCode:'1',employerId:'a',runType:'MONTHLY'});
}
test('Importação da folha agrupa rubricas e verifica vínculo, competência e duplicidade',()=>{
  const line='123;2026-05;003;2;30,50;HE;1,500;20';
  const employees=parse('payrollCalculate',line+'\n123;2026-05;003;2;30,50;BONUS;;12,35');
  assert.equal(employees.length,1);
  assert.equal(employees[0].advancePaidCents,'3050');
  assert.deepEqual(employees[0].events,[{rubricCode:'HE',quantityMilli:1500,unitRateCents:'2000'},{rubricCode:'BONUS',valueCents:'1235'}]);
  for(const wrong of [line+'\n'+line,line.replace('123','124'),line.replace('003','002'),line.replace('-05','-04')])
    assert.throws(()=>parse('payrollCalculate',wrong));
  assert.equal(pendingStaff({...data,runs:[{type:'MONTHLY',status:'closed',items:[{employeeId:'e'}]}]}).length,0);
});
test('folha importa dias distintos e mantém o modelo anterior',()=>{
  const line='123;2026-05;003;2;30,50;HE;1,500;20';
  const dated=day=>line+';2026-05-'+day;
  const result=parse('payrollCalculate',dated('10')+'\n'+dated('21'));
  assert.deepEqual(result[0].events.map(e=>e.workDate),['2026-05-10','2026-05-21']);
  for(const bad of [dated('32'),dated('10')+'\n'+dated('10'),line+'\n'+dated('10'),dated('10').replace(';2026-05-10',';2026-04-10')])
    assert.throws(()=>parse('payrollCalculate',bad));
  const text=layouts.payrollCalculate.replace(';data_trabalhada','')+'\n'+line;
  assert.equal(readPeriodFiles('payrollCalculate',[{name:'legado.csv',text}],data,{employerId:'a',runType:'MONTHLY'})[0].events[0].quantityMilli,1500);
});
test('Lançamentos e extratos conferem partida, conta, data e sinal',()=>{
  const text='123;2026-05;1;120,50;\n123;2026-05;2;;120,50';
  assert.equal(parse('accountingJournal',text)[1].creditCents,'12050');
  assert.throws(()=>parse('accountingJournal',text.replace('120,50','121')),/fecham/);
  assert.throws(()=>parse('accountingJournal',text.replace(';2;',';3;')),/Conta/);
  const line='123;2026-05;1;tx;2026-05-21;-4,5;"A;B"';
  assert.equal(parse('accountingReconcile',line)[0].amountCents,'-450');
  assert.throws(()=>parse('accountingReconcile',line.replace('-21','-32')));
});
test('Sugestões exigem descrição, contexto, fonte e regra sem ambiguidade',()=>{
  const rule={code:'A',description:'Produto de teste especial',tax:'IBS',match:{operation:'VENDA',taxClass:'000001'}};
  const guide={regime:'GERAL',rules:[rule],sources:[{title:'Pacote de teste'}]};
  const item={operation:'VENDA',ncm:'12345678'};
  const describe=(pack)=>guideItem('Produto teste especial',item,false,pack);
  assert.deepEqual(describe(guide)[0].changes,{taxClass:'000001'});
  assert.equal(item.taxClass,undefined);
  assert.equal(describe({...guide,sources:[]}).length,0);
  assert.equal(describe({...guide,rules:[rule,{...rule,code:'B'}]}).length,0);
  assert.equal(guideItem('Produto teste especial',{operation:'COMPRA'},false,guide).length,0);
  assert.equal(guideItem('Produto diferente',item,false,guide).length,0);
  assert.ok(inspectCodes({reformCst:'200',taxClass:'000001'},false,true).some(x=>x.includes('incompatível')));
});
