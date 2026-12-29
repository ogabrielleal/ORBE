import assert from 'node:assert/strict';
import test from 'node:test';
import {bestModel,groups,pending,plan,sameRegime,situation} from '../lib/batch-setup.ts';

const pack=(code,department,regime,rules=[])=>({code,name:code,department,regime,jurisdictionType:'FEDERAL',jurisdictionCode:'BR',rules,terminations:[]});
const context={areas:['fiscal','payroll','accounting'],packs:[pack('SN','fiscal','SIMPLES',[{code:'I',tax:'DAS'}]),pack('SN2','fiscal','SIMPLES',[{code:'X',tax:'DAS'}]),pack('LR','fiscal','REAL'),pack('DP','payroll','GENERAL')],
  accounts:['1','2','3'].map(code=>({code})),employers:[{id:'e1',establishmentId:'b',code:'E1'}]};
const fiscal={fiscalPack:'SN',regimeCode:'SIMPLES',jurisdictionType:'FEDERAL',jurisdictionCode:'BR',taxCode:'DAS'};
const company=(id,preferences={},more={})=>({id,name:id,cnpj:id,revision:0,regime:'SIMPLES',state:'SP',city:'3550308',preferences,...more});
const model=company('a',{...fiscal,ruleCode:'I',issCity:'3550308',employerId:'e9',partnerId:'p9',proLaboreCents:'100',payrollPack:'DP',categoryCode:'CLT',advancePercent:'40',debitAccount:'1',creditAccount:'9'});
const usual=groups.filter(g=>g.on).map(g=>g.id);
const keys=result=>result.changes.map(c=>c.key);

test('empresa vazia recebe o modelo sem dados próprios da outra empresa',()=>{
  const result=plan(model,company('b',{},{state:'RJ',city:'3304557'}),usual,false,context);
  assert.deepEqual(result.preferences,{...fiscal,issCity:'3304557',electronicBookState:'RJ',payrollPack:'DP',categoryCode:'CLT',employerId:'e1',debitAccount:'1'});
  assert.equal(result.changes.find(c=>c.key==='issCity').source,'cadastro');
});
test('valor diferente é mantido, salvo pedido de substituição',()=>{
  const target=company('b',{debitAccount:'2',partnerId:'p1',employerId:'e1',proLaboreCents:'5'});
  const safe=plan(model,target,['accounts'],false,context);
  assert.deepEqual([safe.changes,safe.kept,safe.preferences],[[],['Conta de débito'],target.preferences]);
  const forced=plan(model,target,usual,true,context);
  assert.equal(forced.preferences.debitAccount,'1');
  assert.deepEqual([forced.preferences.partnerId,forced.preferences.employerId,forced.preferences.proLaboreCents],['p1','e1','5']);
  // The registration never replaces a city that was already set.
  assert.equal(plan(model,company('b',{issCity:'3304557'}),usual,true,context).preferences.issCity,'3304557');
});
test('pacote, regime e jurisdição seguem juntos',()=>{
  const target=company('b',{fiscalPack:'SN2',ruleCode:'X'});
  const kept=plan(model,target,['pack'],false,context);
  assert.deepEqual([keys(kept),kept.kept],[[],['Pacote fiscal']]);
  const moved=plan(model,target,['pack'],true,context);
  assert.equal(moved.preferences.fiscalPack,'SN');
  assert.equal('ruleCode' in moved.preferences,false);
  assert.equal(moved.changes.find(c=>c.key==='ruleCode').to,'');
});
test('pacote de outro regime, de outra UF ou sem versão ativa não é copiado',()=>{
  for(const changes of [{fiscalPack:'LR'},{fiscalPack:'ANTIGO'},{jurisdictionType:'STATE',jurisdictionCode:'SP'}]){
    const result=plan(company('a',{...fiscal,...changes}),company('b',{},{state:'RJ'}),['pack'],true,context);
    assert.deepEqual([result.changes,result.notes.length],[[],1]);
  }
});
test('regra fiscal e adiantamento só entram quando marcados; departamento sem acesso fica fora',()=>{
  const all=groups.map(g=>g.id);
  assert.ok(!keys(plan(model,company('b'),usual,false,context)).some(k=>['ruleCode','advancePercent'].includes(k)));
  assert.ok(['ruleCode','advancePercent'].every(k=>keys(plan(model,company('b'),all,false,context)).includes(k)));
  assert.deepEqual(keys(plan(model,company('b'),all,true,{...context,areas:['accounting']})),['debitAccount']);
});
test('pendências, alertas e escolha do modelo',()=>{
  const state=pending(model,context);
  assert.ok(state.missing.every(m=>m.area==='accounting')&&!state.missing.some(m=>/recuperar/.test(m.label)));
  assert.match(state.alerts.join(),/fora do plano ativo: Conta de crédito/);
  assert.match(pending(company('c',{},{regime:null}),context).alerts.join(' '),/Sem regime.*Sem empregador/);
  assert.match(pending(company('b',{fiscalPack:'LR'}),context).alerts.join(),/outro regime/);
  assert.equal(situation({missing:[],alerts:[]}),'Configuração completa');
  const ending=(validTo,today)=>pending(company('b',{fiscalPack:'SN'}),{...context,today,packs:[{...pack('SN','fiscal','SIMPLES'),validTo}]}).alerts.join();
  assert.match(ending('2026-12-31','2026-12-01'),/vence em 31\/12\/2026/);
  assert.match(ending('2026-12-31','2027-01-01'),/venceu/);
  assert.doesNotMatch(ending('2026-12-31','2026-06-01')+ending(null,'2026-12-01'),/vence/);
  assert.equal(situation({missing:[],alerts:['x']}),'A conferir');
  const list=[company('b'),model,company('c',{debitAccount:'1'}),company('d',{},{regime:'REAL'}),company('f',{},{regime:null})];
  assert.equal(bestModel(list,context).id,'a');
  assert.equal(bestModel(list,context,'c').id,'c');
  assert.deepEqual(sameRegime(model,list).map(c=>c.id),['b','c']);
  assert.deepEqual(sameRegime(company('z',{},{regime:null}),list),[]);
});
