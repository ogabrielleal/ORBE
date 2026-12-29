import test from 'node:test';
import assert from 'node:assert/strict';
import {batchRounding,calculateFiscal,type FiscalRule} from '../src/engines/fiscal/fiscal.engine.js';
import {batchItems} from '../src/engines/fiscal/batch-items.js';
const template={competence:'2026-12',regimeCode:'TEST',jurisdiction:{type:'FEDERAL' as const,code:'BR'}};
const run=(rules:FiscalRule[],items:any[])=>calculateFiscal({...template,items},{schemaVersion:1,currency:'BRL',rules});
test('enquadramento exige uma única combinação e impede substituição manual incoerente',()=>{
 const sale:FiscalRule={code:'S',method:'PERCENTAGE',rateBps:1200,match:{cfop:'6102',origin:'SP',destination:'BA',regimeCode:'TEST'}};
 const credit:FiscalRule={code:'C',method:'CREDIT',rateBps:1000,match:{cfop:'2102'}};
 const item={lineId:'1',amountCents:'10000',metadata:{cfop:'6102',origin:'SP',destination:'BA'}};
 assert.equal(run([sale,credit],[item]).netTaxCents,'1200');
 assert.equal(run([sale,credit],[{...item,metadata:{cfop:'2102'}}]).netTaxCents,'-1000');
 assert.throws(()=>run([sale,credit],[{...item,ruleCode:'C'}]),/incompatível/);
 assert.throws(()=>run([sale,{...sale,code:'S2'}],[item]),/ambíguo/);
 assert.throws(()=>run([sale],[{...item,metadata:{}}]),/Nenhum/);
 assert.throws(()=>run([{...sale,match:{cfop:'610'}}],[item]),/Formato/);
});
test('regra pedida disputa só com regras do mesmo tributo',()=>{
 const result:FiscalRule={code:'RESULTADO',method:'ACTUAL_PROFIT',taxCode:'IRPJ',rateBps:1500,lossOffsetCapBps:3000};
 const cbs:FiscalRule={code:'CBS_VENDA',method:'CBS',taxCode:'CBS',rateBps:90,match:{operation:'VENDA',taxClass:'000001'}};
 const profit={lineId:'1',ruleCode:'RESULTADO',amountCents:'10000000',accountingLossCents:'0',additionsCents:'0',exclusionsCents:'0',lossCarryforwardCents:'0'};
 assert.equal(run([result,cbs],[profit]).netTaxCents,'1500000');
 // A rule with a selector in the same tax still has to match.
 assert.throws(()=>run([{...result,code:'A'},{...cbs,taxCode:'IRPJ',method:'PERCENTAGE'}],[{...profit,ruleCode:'A'}]),/Nenhum/);
});
test('entrada sem incidência exige justificativa e não gera imposto nem crédito',()=>{
 const none:FiscalRule={code:'N',method:'NO_INCIDENCE',taxCode:'DAS',match:{operation:'COMPRA'},description:'Entrada fora da receita bruta'};
 const sale:FiscalRule={code:'S',method:'PERCENTAGE',taxCode:'DAS',roundingScope:'PERIOD',rateBps:400,match:{operation:'VENDA'}};
 const item=(lineId:string,operation:string)=>({lineId,amountCents:'10000',metadata:{operation}});
 const out=run([none,sale],[item('1','COMPRA'),item('2','VENDA')]);
 assert.deepEqual([out.totalTaxCents,out.totalCreditsCents,out.lines[0]!.baseCents,out.lines[0]!.components.operationCents],['400','0','0','10000']);
 assert.equal(out.lines[0]!.formula,'Entrada fora da receita bruta');
 assert.throws(()=>run([{...none,description:' '}],[item('1','COMPRA')]),/justificativa/);
 assert.throws(()=>run([none,sale],[item('1','OUTRA')]),/Nenhum/);
 assert.equal(batchRounding([none,sale]),'PERIOD');
 assert.equal(batchRounding([none]),'BATCH');
 const doc={id:'d',gross:'10000',status:'validated',payload:{xmlOrigin:true,items:[{grossCents:'10000',metadata:{operation:'COMPRA'}}]}};
 const pack=(rules:FiscalRule[])=>({pack:{schemaVersion:1 as const,currency:'BRL' as const,rules},regime:'TEST'});
 assert.equal(batchItems([doc],{taxCode:'PIS'},pack([{...none,taxCode:'PIS'}])).length,1);
 // No incidence in one tax says nothing about another.
 assert.throws(()=>batchItems([doc],{taxCode:'DAS'},pack([sale,{...none,taxCode:'PIS'}])),/sem enquadramento/);
});
test('Simples diferencia o limite do fator R sem arredondar o quociente',()=>{
 const rule:FiscalRule={code:'S',method:'SIMPLES_PROGRESSIVE',bands:[{upToCents:null,rateBps:600}],
   factorR:{thresholdBps:2800,belowBands:[{upToCents:null,rateBps:1550}]}};
 const item={lineId:'1',ruleCode:'S',amountCents:'100000',rbt12Cents:'10000000',fs12Cents:'2800000'};
 assert.equal(run([rule],[item]).netTaxCents,'6000');
 assert.equal(run([rule],[{...item,fs12Cents:'2799999'}]).netTaxCents,'15500');
 assert.equal(run([{...rule,excludedShareBps:2000}],[item]).netTaxCents,'4800');
 assert.throws(()=>run([rule],[item,{...item,lineId:'2',fs12Cents:'1'}]),/FS12/);
});

test('Presumido rateia o excesso por atividade e usa um único adicional no período',()=>{
 const a:FiscalRule={code:'A',method:'PRESUMPTIVE',taxCode:'IRPJ',rateBps:1500,presumptionRateBps:800,
  higherPresumption:{revenueLimitCents:'100000',increaseBps:1000},additionalThresholdCents:'20000',additionalRateBps:1000};
 const b={...a,code:'B',presumptionRateBps:3200};
 const items=[{lineId:'1',ruleCode:'A',amountCents:'150000'},{lineId:'2',ruleCode:'B',amountCents:'50000'}];
 const out=run([a,b],items);
 assert.deepEqual(out.lines.map(l=>l.baseCents),['12600','16800']);
 assert.equal(out.netTaxCents,'5350');
 assert.equal(run([a,b],items.reverse()).netTaxCents,'5350');
 assert.throws(()=>run([a,{...b,higherPresumption:undefined}],items),/inconsistentes/);
});

test('Lucro real compensa até o teto, separa prejuízo e calcula adicional',()=>{
 const r:FiscalRule={code:'R',method:'ACTUAL_PROFIT',taxCode:'IRPJ',rateBps:1500,lossOffsetCapBps:3000,additionalThresholdCents:'60000',additionalRateBps:1000};
 const item={lineId:'1',ruleCode:'R',amountCents:'100000',accountingLossCents:'0',additionsCents:'20000',exclusionsCents:'10000',lossCarryforwardCents:'40000'};
 const result=run([r],[item]).lines[0]!;
 assert.equal(result.baseCents,'77000');
 assert.equal(result.taxCents,'13250');
 assert.equal(result.components.closingLossCents,'7000');
 const loss=run([r],[{...item,amountCents:'0',accountingLossCents:'90000'}]).lines[0]!;
 assert.equal(loss.taxCents,'0');
 assert.equal(loss.components.closingLossCents,'120000');
 assert.throws(()=>run([r],[item,{...item,lineId:'2'}]),/único/);
 assert.throws(()=>run([r],[{...item,accountingLossCents:'1'}]),/prejuízo/);
});

const operation={lineId:'01',amountCents:'100000',metadata:{taxClass:'000001'}};
test('IBS separa UF e município após redução e diferimento',()=>{
 const ibs:FiscalRule={code:'I',method:'IBS',taxCode:'IBS',stateRateBps:1200,municipalRateBps:300,match:operation.metadata,reductionBps:6000,deferralBps:2500};
 const result=run([ibs],[operation]).lines[0]!;
 assert.equal(result.components.stateCents,'3600');
 assert.equal(result.components.municipalCents,'900');
 assert.equal(result.components.stateDeferredCents,'1200');
 assert.equal(result.taxCents,'4500');
 assert.throws(()=>run([{...ibs,municipalRateBps:undefined}],[operation]),/municipal/);
});
test('CBS confere classificação, centavos e não mistura créditos do IBS',()=>{
 const cbs:FiscalRule={code:'C',method:'CBS',taxCode:'CBS',rateBps:900,match:operation.metadata,reductionBps:5000};
 const credit:FiscalRule={code:'K',method:'CREDIT',taxCode:'IBS',rateBps:900,match:{taxClass:'000002'}};
 assert.equal(run([cbs],[{...operation,amountCents:'100'}]).netTaxCents,'5');
 assert.throws(()=>run([cbs,credit],[operation,{...operation,lineId:'02',metadata:credit.match}]),/Separate/);
 assert.throws(()=>run([{...cbs,match:{operation:'SALE'}}],[{...operation,metadata:{operation:'SALE'}}]),/classificação/);
});
test('IS combina valor sobre a base e quantidade fracionada com unidade obrigatória',()=>{
 const is:FiscalRule={code:'S',method:'SELECTIVE',taxCode:'IS',rateBps:100,match:operation.metadata,unitCents:'25',unit:'L'};
 const item={...operation,quantityMilli:'2500',unit:'L'};
 assert.equal(run([is],[item]).netTaxCents,'1063');
 assert.equal(run([{...is,rateBps:undefined}],[item]).netTaxCents,'63');
 assert.throws(()=>run([is],[{...item,unit:'KG'}]),/unidade/);
 assert.throws(()=>run([is],[operation]),/quantityMilli/);
});

import {batchItems} from '../src/engines/fiscal/batch-items.js';
test('lote separa itens e base tributável, confere o bruto e conserva identificação da origem',()=>{
 const doc={id:'documento',status:'validated',gross:'2000',payload:{items:[
   {metadata:{operation:'VENDA'},grossCents:'1200',taxableBaseCents:'1000'},
   {metadata:{operation:'VENDA'},grossCents:'800'}]}};
 const items=batchItems([doc],{});
 assert.equal(items[1]!.lineId,'documento-2');
 const r:FiscalRule={code:'S',method:'PERCENTAGE',taxCode:'TESTE',rateBps:1000,match:{operation:'VENDA'}};
 assert.equal(run([r],items).netTaxCents,'180');
 assert.throws(()=>batchItems([{...doc,gross:'2001'}],{}),/diverge/);
 assert.throws(()=>batchItems([{...doc,status:'received'}],{}),/validado/);
 assert.throws(()=>batchItems([{...doc,payload:{}}],{}),/natureza/);
});

test('ICMS de SP · operação interna a 18% com crédito integral admitido em separado',()=>{
 const result=calculateFiscal({...template,competence:'2026-01',jurisdiction:{type:'STATE',code:'SP'},items:[
  {lineId:'1',amountCents:'1000000',metadata:{cfop:'5102',origin:'SP',destination:'SP'}},
  {lineId:'2',amountCents:'400000',metadata:{cfop:'1102',origin:'SP',destination:'SP'}}
 ]},{schemaVersion:1,currency:'BRL',rules:[
  {code:'VENDA',method:'PERCENTAGE',taxCode:'ICMS',rateBps:1800,match:{cfop:'5102',origin:'SP',destination:'SP'}},
  {code:'COMPRA',method:'CREDIT',taxCode:'ICMS',rateBps:1800,match:{cfop:'1102',origin:'SP',destination:'SP'}}
 ]});
 assert.deepEqual([result.totalTaxCents,result.totalCreditsCents,result.netTaxCents],['180000','72000','108000']);
});

test('PIS e Cofins cumulativos · bases tributáveis de 10 mil já ajustadas, apurações independentes',()=>{
 for(const [code,rateBps,expected] of [['PIS',65,'6500'],['COFINS',300,'30000']] as const){
  const result=run([{code,taxCode:code,method:'PERCENTAGE',rateBps}],[{lineId:'1',ruleCode:code,amountCents:'1000000'}]);
  assert.equal(result.taxCode,code);
  assert.equal(result.netTaxCents,expected);
 }
});

test('CSLL · comércio com presunção de 12% e contribuição de 9%, sem excesso de receita',()=>{
 const result=run([{code:'C',method:'PRESUMPTIVE',taxCode:'CSLL',presumptionRateBps:1200,rateBps:900}],
   [{lineId:'1',ruleCode:'C',amountCents:'1000000'}]);
 assert.deepEqual([result.lines[0]!.baseCents,result.netTaxCents],['120000','10800']);
});

test('Transição de 2026 · destaque teórico de IBS estadual e CBS em base comum de 10 mil',()=>{
 const sample={...operation,amountCents:'1000000'};
 const ibs=run([{code:'I',method:'IBS',taxCode:'IBS',stateRateBps:10,municipalRateBps:0,match:operation.metadata}],[sample]);
 const cbs=run([{code:'C',method:'CBS',taxCode:'CBS',rateBps:90,match:operation.metadata}],[sample]);
 assert.deepEqual([ibs.lines[0]!.components.stateCents,ibs.lines[0]!.components.municipalCents,ibs.netTaxCents,cbs.netTaxCents],
   ['1000','0','1000','9000']);
});
