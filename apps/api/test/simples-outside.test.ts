import test from 'node:test';
import assert from 'node:assert/strict';
import {batchItems} from '../src/engines/fiscal/batch-items.js';
import {applyCorrections} from '../src/engines/fiscal/code-corrections.js';
import {calculateFiscal,type FiscalRule} from '../src/engines/fiscal/fiscal.engine.js';
import {validateOutside} from '../src/engines/fiscal/simples-outside.js';

// Round numbers: 10% of revenue, 40% of it for the tax that can leave the DAS.
const das=(operation:string,code:string):FiscalRule=>({code:'DAS_'+operation,taxCode:'DAS',method:'SIMPLES_PROGRESSIVE',match:{operation},roundingScope:'BATCH',sublimitCents:'360000000',
  issCapBps:500,bands:[{upToCents:null,rateBps:1000,deductionCents:'0',dasSharesBps:{[code]:4000,OUTROS:6000}}]});
const stateRates={state:'SP',internalBps:[700,1800],interstateBps:[400,1200]};
const icms:FiscalRule={code:'ICMS',taxCode:'ICMS',method:'PERCENTAGE',taxSource:'DOCUMENT',rateBps:3000,match:{operation:'REVENDA'},stateRates,sublimitStatus:'EXCEEDED'};
const difal:FiscalRule={code:'DIFAL',taxCode:'DIFAL',method:'DIFAL',match:{operation:'COMPRA'},internalRateBps:1800,interstateRateBps:1200,baseMode:'GROSS',
  purchaseDifal:{state:'SP',internalBps:[700,1200,1800,2500],importedRateBps:400},sublimitStatus:'WITHIN'};
const rules:FiscalRule[]=[das('REVENDA','ICMS'),das('SERVICO_PRESTADO','ISS'),icms,difal,
  {code:'DAS_COMPRA',taxCode:'DAS',method:'NO_INCIDENCE',match:{operation:'COMPRA'},description:'Entrada'}];
type Part={metadata?:object}&Record<string,unknown>;
const run=(taxCode:string,parts:Part[],inputs:object={},pack=rules)=>{
  const all={schemaVersion:1 as const,currency:'BRL' as const,rules:pack};
  const items=batchItems([{id:'d',gross:String(parts.length*100000),status:'validated',payload:{xmlOrigin:true,items:parts.map(({metadata,...p})=>({grossCents:'100000',...p,
    metadata:{origin:'SP',destination:'SP',...metadata}}))}}],{taxCode,rbt12Cents:'10000000',...inputs},{pack:all,regime:'SIMPLES'});
  return items.length?calculateFiscal({competence:'2027-03',regimeCode:'SIMPLES',jurisdiction:{type:'FEDERAL',code:'BR'},items},{...all,rules:pack.filter(r=>r.taxCode===taxCode)}):null;
};
const service=(part:object={})=>({metadata:{operation:'SERVICO_PRESTADO'},...part});
const buy=(metadata:object,part:object={})=>({metadata:{operation:'COMPRA',origin:'MG',csosn:'102',...metadata},...part});

test('DAS desconta só o ISS da nota com retenção',()=>{
  assert.equal(run('DAS',[service()])!.totalTaxCents,'10000');
  const kept=run('DAS',[service({issCents:'4000',issWithheldCents:'4000'}),service()])!;
  assert.deepEqual(kept.lines.map(l=>l.taxCents),['6000','10000']);
  assert.deepEqual([kept.lines[0]!.components.excludedCents,kept.lines[0]!.components.dasISSCents,kept.lines[0]!.components.note],['4000',undefined,'ISS retido pelo cliente: não entra no DAS']);
  assert.throws(()=>run('DAS',[service({issCents:'4000',issWithheldCents:'1000'})]),/retenção total/);
  // A pack without the split keeps the full DAS and says so.
  const plain=run('DAS',[service({issWithheldCents:'4000'})],{},[{...das('SERVICO_PRESTADO','ISS'),issCapBps:undefined,sublimitCents:undefined,bands:[{upToCents:null,rateBps:1000}]}])!;
  assert.equal(plain.totalTaxCents,'10000');
  assert.match(String(plain.lines[0]!.components.note),/não descontado/);
});
test('DAS desconta o ICMS da mercadoria com substituição já paga',()=>{
  const sale=run('DAS',[{metadata:{operation:'REVENDA',csosn:'500'}},{metadata:{operation:'REVENDA',csosn:'102'}}])!;
  assert.deepEqual(sale.lines.map(l=>l.taxCents),['6000','10000']);
});
test('arredondamento do DAS não mistura vendas com e sem desconto',()=>{
  const parts=[service(),service({issWithheldCents:'4000'}),service(),service({issWithheldCents:'4000'})];
  const total=run('DAS',parts,{rbt12Cents:'9999999'})!.lines.reduce((n,l)=>n+Number(l.taxCents),0);
  assert.equal(total,32000);
});
test('ICMS fora do DAS só existe para empresa impedida',()=>{
  const sale=[{metadata:{operation:'REVENDA',cst:'00'},icmsBaseCents:'100000',icmsCents:'18000'}];
  assert.equal(run('ICMS',sale),null);
  assert.equal(run('ICMS',sale,{sublimitStatus:'EXCEEDED'})!.totalTaxCents,'18000');
  assert.equal(run('DAS',sale,{sublimitStatus:'EXCEEDED'})!.totalTaxCents,'6000');
  assert.throws(()=>run('ICMS',sale,{rbt12Cents:'360000001'}),/impedida/);
  assert.throws(()=>calculateFiscal({competence:'2027-03',regimeCode:'SIMPLES',jurisdiction:{type:'FEDERAL',code:'BR'},
    items:[{lineId:'1',ruleCode:'ICMS',amountCents:'1',metadata:{operation:'REVENDA'}}]},{schemaVersion:1,currency:'BRL',rules:[icms]}),/incompatível/);
});
test('IBS sai do DAS junto com o ICMS e aceita crédito nas compras',()=>{
  const meta={taxClass:'000001',reformCst:'000'},only={sublimitStatus:'EXCEEDED' as const};
  const pack:FiscalRule[]=[...rules,{code:'IBS_V',taxCode:'IBS',method:'IBS',stateRateBps:5,municipalRateBps:5,match:{operation:'REVENDA',...meta},...only},
    {code:'IBS_C',taxCode:'IBS',method:'CREDIT',rateBps:10,match:{operation:'COMPRA',supplierRegime:'NORMAL',...meta},...only}];
  const sale=[{metadata:{operation:'REVENDA',...meta},reformBaseCents:'100000'}],purchase=[{metadata:{operation:'COMPRA',supplierRegime:'NORMAL',...meta},reformBaseCents:'100000'}];
  assert.equal(run('IBS',sale,{},pack),null);
  assert.equal(run('IBS',sale,only,pack)!.totalTaxCents,'100');
  assert.equal(run('IBS',purchase,only,pack)!.totalCreditsCents,'100');
  assert.throws(()=>run('IBS',[{metadata:{operation:'COMPRA',...meta},reformBaseCents:'100000'}],only,pack),/regime do fornecedor/);
  assert.throws(()=>run('IBS',[{metadata:{operation:'REVENDA',...meta}}],only,pack),/base específica de IBS/);
});
test('DIFAL usa a diferença entre as alíquotas nas compras de outros estados',()=>{
  const one=(meta:object,part:object={})=>run('DIFAL',[buy(meta,part)])!;
  const general=one({});
  assert.deepEqual([general.totalTaxCents,general.lines[0]!.components.generalRate],['6000',1]);
  assert.equal(one({internalRateBps:'2500'}).totalTaxCents,'13000');
  assert.equal(one({internalRateBps:'700'}).totalTaxCents,'0');
  // Imported goods: by the origin of the product or, without it, by the 4% in the invoice.
  assert.equal(one({goodsOrigin:'2'}).totalTaxCents,'14000');
  assert.equal(one({goodsOrigin:'6'}).totalTaxCents,'6000');
  assert.equal(one({csosn:'',cst:'00'},{icmsBaseCents:'100000',icmsCents:'4000'}).totalTaxCents,'14000');
  // A reduced base in the origin does not reduce the difference.
  assert.equal(one({csosn:'',cst:'20'},{icmsBaseCents:'50000',icmsCents:'6000'}).totalTaxCents,'6000');
  for(const [meta,note] of [[{origin:'SP'},/dentro do estado/],[{csosn:'500'},/antecipação/],[{csosn:'',cst:'40'},/isenta/]] as [object,RegExp][]){
    const free=one(meta);
    assert.equal(free.totalTaxCents,'0');assert.match(String(free.lines[0]!.components.note),note);
  }
  assert.throws(()=>one({origin:''}),/UF de origem/);
  assert.throws(()=>one({destination:'RJ'}),/só tem o DIFAL de SP/);
  assert.throws(()=>one({internalRateBps:'1700'}),/alíquota interna/);
  assert.equal(run('DIFAL',[buy({})],{sublimitStatus:'EXCEEDED'}),null);
  assert.equal(run('DIFAL',[service()]),null);
});
test('pacote e revisão conferem o DIFAL e a situação do sublimite',()=>{
  rules.forEach(validateOutside);
  for(const bad of [{...difal,internalRateBps:1700},{...difal,method:'PERCENTAGE'},{...difal,purchaseDifal:{state:'SP',internalBps:[],importedRateBps:400}},
    {...icms,sublimitStatus:'OTHER'},{...das('REVENDA','ICMS'),sublimitStatus:'WITHIN'}])assert.throws(()=>validateOutside(bad as FiscalRule));
  const raw={items:[{metadata:{operation:'COMPRA'}}]};
  const change=(after:string)=>applyCorrections(raw,[{index:1,field:'internalRateBps',before:'',after}],'RICMS/SP, art. 54');
  assert.equal((change('1200').payload.items![0]!.metadata as Record<string,string>).internalRateBps,'1200');
  assert.throws(()=>change('12%'));
});
