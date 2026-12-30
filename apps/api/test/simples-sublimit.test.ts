import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateFiscal,validateDocumentCredit,type FiscalRule} from '../src/engines/fiscal/fiscal.engine.js';
import {validateSimples} from '../src/engines/fiscal/validate-simples.js';
import {batchItems} from '../src/engines/fiscal/batch-items.js';
import {applyCorrections} from '../src/engines/fiscal/code-corrections.js';
import {supplierRegime} from '../src/engines/fiscal/supplier-regime.js';

const run=(rule:FiscalRule,items:any[])=>calculateFiscal({competence:'2027-03',regimeCode:'SIMPLES',jurisdiction:{type:'FEDERAL',code:'BR'},items},
  {schemaVersion:1,currency:'BRL',rules:[rule]});
const parts=(components:Record<string,unknown>)=>Object.fromEntries(Object.entries(components).filter(([k])=>/^das[A-Z]+Cents$/.test(k)).map(([k,v])=>[k.slice(3,-5),Number(v)]));
// Annexes I and III of CGSN 196/2026, bands 5 and 6.
const trade:FiscalRule={code:'I',method:'SIMPLES_PROGRESSIVE',taxCode:'DAS',sublimitCents:'360000000',revenueLimitCents:'480000000',issCapBps:500,bands:[
  {upToCents:'360000000',rateBps:1430,deductionCents:'8730000',dasSharesBps:{IRPJ:550,CSLL:350,CBS:1533,CPP:4200,ICMS:3350,IBS:17}},
  {upToCents:null,rateBps:1890,deductionCents:'37800000',dasSharesBps:{IRPJ:1358,CSLL:1006,CBS:3402,CPP:4234},
    localTaxes:{rateBps:1430,deductionCents:'8730000',sharesBps:{ICMS:3350,IBS:17}}}]};
const services:FiscalRule={...trade,code:'III',bands:[
  {upToCents:'360000000',rateBps:2100,deductionCents:'12564000',dasSharesBps:{IRPJ:400,CSLL:350,CBS:1543,CPP:4340,ISS:3350,IBS:17}},
  {upToCents:null,rateBps:3290,deductionCents:'64800000',dasSharesBps:{IRPJ:3509,CSLL:1504,CBS:1929,CPP:3058},
    localTaxes:{rateBps:2100,deductionCents:'12564000',sharesBps:{ISS:3350,IBS:17}}}]};
const item=(rbt12Cents:string,sublimitStatus?:string)=>({lineId:'1',ruleCode:'',amountCents:'10000000',rbt12Cents,sublimitStatus});
const line=(rule:FiscalRule,...args:[string,string?])=>run(rule,[{...item(...args),ruleCode:rule.code}]).lines[0]!;

test('acima do sublimite, ICMS e IBS seguem a fórmula da 5ª faixa',()=>{
  // RBT12 of R$ 4,000,000. Federal: 18.90% - 378,000/4,000,000 = 9.45%. Local: (14.30% - 87,300/4,000,000) x 33.67% = 4.0799615...%.
  const within=line(trade,'400000000','WITHIN');
  assert.equal(within.taxCents,String(Math.round(10000000*(0.0945+0.121175*0.3367))));
  const split=parts(within.components);
  assert.equal(split.ICMS,Math.round(10000000*0.121175*0.335));
  assert.equal(split.CBS,Math.round(10000000*0.0945*0.3402));
  assert.equal(Object.values(split).reduce((a,b)=>a+b),Number(within.taxCents));
  // Outside the DAS only the federal taxes remain.
  const exceeded=line(trade,'400000000','EXCEEDED');
  assert.equal(exceeded.taxCents,'945000');
  assert.deepEqual(Object.keys(parts(exceeded.components)),['CBS','CPP','CSLL','IRPJ']);
  assert.throws(()=>line(trade,'400000000'),/impedida/);
  assert.throws(()=>line(trade,'400000000','TALVEZ'),/impedida/);
  assert.throws(()=>line(trade,'480000001','WITHIN'),/acima do limite/);
});
test('empresa impedida com receita menor continua sem ICMS e IBS no DAS',()=>{
  const whole=line(trade,'300000000'),federal=line(trade,'300000000','EXCEEDED');
  assert.equal(whole.taxCents,String(Math.round(10000000*(0.143-0.0291))));
  assert.equal(federal.taxCents,String(Math.round(10000000*0.1139*0.6633)));
  assert.equal(federal.components.excludedTaxes,'ICMS, IBS');
  assert.throws(()=>run(trade,[item('300000000'),{...item('300000000','EXCEEDED'),lineId:'2'}].map(i=>({...i,ruleCode:'I'}))),/sublimite divergente/);
});
test('ISS para em 5% e os outros tributos recebem a diferença',()=>{
  // Below 14.92537% the usual split applies.
  assert.equal(line(services,'200000000').components.issCapBps,undefined);
  const high=line(services,'340000000'),rate=0.21-125640/3400000,split=parts(high.components);
  assert.equal(high.taxCents,String(Math.round(10000000*rate)));
  assert.equal(split.ISS,500000);
  // The annex rounds these shares to 6.02%, 5.26%, 23.20%, 65.26% and 0.26%.
  for(const [code,share] of [['IRPJ',.0602],['CSLL',.0526],['CBS',.2320],['CPP',.6526],['IBS',.0026]] as const)
    assert.ok(Math.abs(split[code]!/(10000000*(rate-.05))-share)<.0001,code);
  assert.equal(parts(line(services,'400000000','WITHIN').components).ISS,500000);
  assert.equal(parts(line(services,'400000000','EXCEEDED').components).ISS,undefined);
});
test('pacote recusa faixa acima do sublimite sem a fórmula própria',()=>{
  validateSimples(trade);validateSimples(services);
  const [first,last]=trade.bands!;
  assert.throws(()=>validateSimples({...trade,bands:[first!,{...last!,localTaxes:undefined}]}),/sem a fórmula/);
  assert.throws(()=>validateSimples({...trade,bands:[first!,{...last!,localTaxes:{rateBps:1430,sharesBps:{CPP:100}}}]}),/Revise a fórmula/);
  assert.throws(()=>validateSimples({...trade,bands:[{...first!,dasSharesBps:undefined},last!]}),/dasSharesBps/);
});

const match=(supplier:string)=>({operation:'COMPRA',supplierRegime:supplier});
const credit:FiscalRule[]=[{code:'N',method:'CREDIT',taxCode:'CBS',rateBps:1040,match:match('NORMAL')},
  {code:'S',method:'CREDIT',taxCode:'CBS',rateBps:1040,creditSource:'DOCUMENT',match:match('SIMPLES')},
  {code:'M',method:'NO_INCIDENCE',taxCode:'CBS',match:match('MEI'),description:'MEI não gera crédito'}];
const scope={pack:{schemaVersion:1 as const,currency:'BRL' as const,rules:credit},regime:'REAL'};
const buy=(payload:object,part:object={})=>{
  const items=batchItems([{id:'d',gross:'100000',status:'validated',payload:{xmlOrigin:true,...payload,
    items:[{grossCents:'100000',direction:'ENTRADA',metadata:{operation:'COMPRA'},...part}]}}],{taxCode:'CBS'},scope);
  return calculateFiscal({competence:'2027-03',regimeCode:'REAL',jurisdiction:{type:'FEDERAL',code:'BR'},items},scope.pack).totalCreditsCents;
};
test('compra de fornecedor do Simples dá crédito só do valor na nota',()=>{
  assert.equal(buy({crt:'3'},{reformBaseCents:'100000'}),'10400');
  assert.equal(buy({crt:'1'},{cbsSimplesCents:'1746'}),'1746');
  assert.equal(buy({crt:'4'}),'0');
  // The supplier chose the regular regime for IBS and CBS.
  assert.equal(buy({crt:'1',reformRegime:'1'},{reformBaseCents:'100000'}),'10400');
  assert.throws(()=>buy({crt:'1'}),/Informe o valor de CBS/);
  assert.throws(()=>buy({crt:'1'},{cbsSimplesCents:'10401'}),/passa da alíquota/);
  assert.throws(()=>buy({}),/regime do fornecedor/);
  assert.throws(()=>buy({crt:'3',reformRegime:'2'}),/regime do fornecedor/);
});
test('revisão completa o regime e o valor que a nota do fornecedor não trouxe',()=>{
  const service=(values:object={})=>({xmlOrigin:true,...values,items:[{grossCents:'100000',metadata:{operation:'COMPRA'}}]});
  const fix=(field:string,after:string)=>({index:1,field,before:'',after});
  const saved=applyCorrections(service({simplesOption:'3'}),[fix('cbsSimplesCents','1746')],'Extrato do fornecedor').payload;
  assert.equal(buy(saved,saved.items![0]),'1746');
  const regular=applyCorrections(service(),[fix('supplierRegime','NORMAL'),fix('reformBaseCents','100000')],'Cadastro').payload;
  assert.equal(buy(regular,regular.items![0]),'10400');
  assert.throws(()=>applyCorrections(service(),[fix('supplierRegime','OUTRO')],'Cadastro'));
});
test('regime do fornecedor sai do CRT, da opção e da NFS-e',()=>{
  assert.deepEqual([supplierRegime({crt:'2'},{},'IBS'),supplierRegime({crt:'2'},{},'CBS')],['NORMAL','SIMPLES']);
  assert.deepEqual(['1','2','3','9'].map(simplesOption=>supplierRegime({simplesOption},{},'CBS')),['NORMAL','MEI','SIMPLES',undefined]);
  assert.throws(()=>validateDocumentCredit({...credit[1]!,match:{operation:'COMPRA'}}),/regime do fornecedor/);
});
