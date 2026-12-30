import test from 'node:test';
import assert from 'node:assert/strict';
import {batchItems} from '../src/engines/fiscal/batch-items.js';
import {applyCorrections} from '../src/engines/fiscal/code-corrections.js';
import {calculateFiscal,type FiscalRule} from '../src/engines/fiscal/fiscal.engine.js';
import {validateSubstitution} from '../src/engines/fiscal/substitution.js';

const internalBps=[700,1200,1800,2500];
const advance:FiscalRule={code:'ANTECIPACAO',taxCode:'ANTECIPACAO',method:'ANTICIPATION_TOTAL',match:{operation:'COMPRA'},sublimitStatus:'WITHIN',internalRateBps:1800,interstateRateBps:1200,
  baseMode:'MVA_ADJUSTED',purchaseAdvance:{state:'SP',internalBps,importedRateBps:400}};
const withheld:FiscalRule={code:'ICMS_ST',taxCode:'ICMS_ST',method:'MVA_ST',match:{operation:'REVENDA'},saleSubstitution:{state:'SP',internalBps}};
const difal:FiscalRule={code:'DIFAL',taxCode:'DIFAL',method:'DIFAL',match:{operation:'COMPRA'},sublimitStatus:'WITHIN',internalRateBps:1800,interstateRateBps:1200,baseMode:'GROSS',
  purchaseDifal:{state:'SP',internalBps,importedRateBps:400}};
const credit:FiscalRule={code:'ICMS_C',taxCode:'ICMS',method:'CREDIT',taxSource:'DOCUMENT',rateBps:3000,match:{operation:'COMPRA'},sublimitStatus:'EXCEEDED',
  stateRates:{state:'SP',internalBps,interstateBps:[400,1200]}};
const rules=[advance,withheld,difal,credit];
const run=(taxCode:string,metadata:object,values:object={},inputs:object={})=>{
  const pack={schemaVersion:1 as const,currency:'BRL' as const,rules};
  const items=batchItems([{id:'d',gross:'100000',status:'validated',payload:{xmlOrigin:true,items:[{grossCents:'100000',...values,metadata:{origin:'SP',destination:'SP',...metadata}}]}}],
    {taxCode,...inputs},{pack,regime:'SIMPLES'});
  return items.length?calculateFiscal({competence:'2027-03',regimeCode:'SIMPLES',jurisdiction:{type:'FEDERAL',code:'BR'},items},{...pack,rules:rules.filter(r=>r.taxCode===taxCode)}):null;
};
const buy=(meta:object,values:object={},tax='ANTECIPACAO')=>run(tax,{operation:'COMPRA',origin:'MG',csosn:'102',...meta},values)!;
const regular={csosn:'',cst:'00'},stated={icmsBaseCents:'100000',icmsCents:'12000'};

test('antecipação usa o IVA-ST original para fornecedor do Simples e o ajustado para os demais',()=>{
  // 1.000,00 x 1,40 x 18% - 120,00
  assert.equal(buy({stMarginBps:'4000'}).totalTaxCents,'13200');
  // 1.000,00 x 1,40 x 0,88 / 0,82 x 18% - 120,00
  const adjusted=buy({...regular,stMarginBps:'4000'},stated);
  assert.deepEqual([adjusted.totalTaxCents,adjusted.lines[0]!.baseCents,adjusted.lines[0]!.components.adjustedMargin],['15044','150244',1]);
  assert.equal(buy({...regular,stMarginBps:'4000'},{...stated,ipiCents:'5000'}).totalTaxCents,'16396');
  assert.equal(buy({...regular,stMarginBps:'4000',goodsOrigin:'2'},{icmsBaseCents:'100000',icmsCents:'4000'}).totalTaxCents,'25502');
  // The same rate on both sides needs no adjustment.
  assert.equal(buy({...regular,stMarginBps:'4000',internalRateBps:'1200'},stated).totalTaxCents,'4800');
  // Final price set by the authority instead of a margin.
  assert.equal(buy({},{icmsStBaseCents:'200000'}).totalTaxCents,'24000');
  assert.equal(buy({stMarginBps:'4000',internalRateBps:'700'}).totalTaxCents,'0');
});
test('antecipação só existe para produto em substituição sem retenção',()=>{
  const plain=buy({}),coded=buy({cest:'2105301'});
  assert.deepEqual([plain.totalTaxCents,plain.lines[0]!.components.checkMargin,coded.lines[0]!.components.checkMargin],['0',undefined,1]);
  assert.match(String(buy({csosn:'202'},{icmsStCents:'500'}).lines[0]!.components.note),/já retido/);
  assert.match(String(buy({origin:'SP',csosn:'500'}).lines[0]!.components.note),/dentro do estado/);
  assert.throws(()=>buy({csosn:'500'}),/Informe o IVA-ST/);
  assert.equal(buy({csosn:'500',stMarginBps:'0'}).totalTaxCents,'0');
  assert.throws(()=>buy({...regular,stMarginBps:'4000'}),/valor de ICMS da operação do fornecedor/);
  assert.throws(()=>buy({destination:'RJ',stMarginBps:'4000'}),/só tem a antecipação de SP/);
  assert.throws(()=>buy({stMarginBps:'4000',internalRateBps:'1700'}),/alíquota interna/);
});
test('antecipação e DIFAL nunca somam a mesma compra',()=>{
  const both=(meta:object)=>[buy(meta).totalTaxCents,buy(meta,{},'DIFAL').totalTaxCents];
  assert.deepEqual([both({}),both({stMarginBps:'4000'}),both({csosn:'500',stMarginBps:'0'})],[['0','6000'],['13200','0'],['0','6000']]);
  assert.throws(()=>buy({csosn:'500'},{},'DIFAL'),/Informe o IVA-ST/);
  // Barred company: general rules, not covered yet. Stop instead of giving a credit.
  assert.equal(run('ANTECIPACAO',{operation:'COMPRA',origin:'MG'},{},{sublimitStatus:'EXCEEDED'}),null);
  assert.throws(()=>run('ICMS',{operation:'COMPRA',origin:'MG',...regular,stMarginBps:'4000'},stated,{sublimitStatus:'EXCEEDED'}),/empresa impedida/);
});
test('ICMS-ST da venda segue a nota e aponta divergência',()=>{
  const sell=(meta:object,values:object={})=>run('ICMS_ST',{operation:'REVENDA',csosn:'202',...meta},values)!;
  const right=sell({},{icmsStBaseCents:'140000',icmsStCents:'7200'}),wrong=sell({},{icmsStBaseCents:'140000',icmsStCents:'9000'});
  assert.deepEqual([right.totalTaxCents,right.lines[0]!.components.divergent],['7200',undefined]);
  assert.deepEqual([wrong.totalTaxCents,wrong.lines[0]!.components.divergent],['9000',1]);
  // The 2% fund charged with the substitution, and a barred company that deducts the tax of the invoice.
  assert.equal(sell({},{icmsStBaseCents:'140000',icmsStCents:'10000'}).lines[0]!.components.divergent,undefined);
  assert.equal(sell({csosn:'',cst:'10'},{icmsCents:'18000',icmsStBaseCents:'140000',icmsStCents:'7200'}).lines[0]!.components.divergent,undefined);
  assert.equal(sell({csosn:'102'}).totalTaxCents,'0');
  assert.equal(sell({csosn:'500'}).totalTaxCents,'0');
  assert.throws(()=>sell({}),/Informe o valor de ICMS-ST/);
  assert.throws(()=>sell({destination:'MG'},{icmsStCents:'7200'}),/só tem o ICMS-ST de SP/);
});
test('pacote e revisão conferem a substituição',()=>{
  rules.forEach(validateSubstitution);
  for(const bad of [{...advance,method:'DIFAL'},{...advance,internalRateBps:1700},{...withheld,method:'PERCENTAGE'},{...withheld,saleSubstitution:{state:'SP',internalBps:[]}},
    {...withheld,purchaseAdvance:advance.purchaseAdvance}])assert.throws(()=>validateSubstitution(bad as FiscalRule));
  const change=(field:string,after:string)=>applyCorrections({items:[{metadata:{operation:'COMPRA'}}]},[{index:1,field,before:'',after}],'Portaria SRE').payload.items![0]!;
  assert.equal((change('stMarginBps','0').metadata as Record<string,string>).stMarginBps,'0');
  assert.equal((change('icmsStBaseCents','200000') as Record<string,unknown>).icmsStBaseCents,'200000');
  assert.throws(()=>change('stMarginBps','28,5'));
});
