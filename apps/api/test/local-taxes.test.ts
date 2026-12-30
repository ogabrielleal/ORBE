import test from 'node:test';
import assert from 'node:assert/strict';
import {batchItems} from '../src/engines/fiscal/batch-items.js';
import {applyCorrections} from '../src/engines/fiscal/code-corrections.js';
import {calculateFiscal,type FiscalRule} from '../src/engines/fiscal/fiscal.engine.js';
import {validateLocalRule} from '../src/engines/fiscal/local-taxes.js';

const stateRates={state:'SP',internalBps:[700,1200,1800,2500],interstateBps:[400,1200],reduced:{states:['BA','ES'],ratesBps:[400,700]}};
const shared={taxSource:'DOCUMENT' as const};
const sale:FiscalRule={code:'V',taxCode:'ICMS',method:'PERCENTAGE',rateBps:3000,match:{operation:'REVENDA'},stateRates,...shared};
const purchase:FiscalRule={...sale,code:'C',method:'CREDIT',match:{operation:'COMPRA'}};
const service:FiscalRule={code:'P',taxCode:'ISS',method:'PERCENTAGE',rateBps:500,minimumRateBps:200,match:{operation:'SERVICO_PRESTADO'},...shared};
const taken:FiscalRule={...service,code:'T',method:'WITHHOLDING',balanceTreatment:'LIABILITY',match:{operation:'SERVICO_TOMADO'}};
const rules=[sale,purchase,service,taken];
const run=(operation:string,part:object,metadata:object={},pack=rules)=>{
  const scope={pack:{schemaVersion:1 as const,currency:'BRL' as const,rules:pack},regime:'REAL'},taxCode=operation.startsWith('SERVICO')?'ISS':'ICMS';
  const items=batchItems([{id:'d',gross:'100000',status:'validated',payload:{xmlOrigin:true,items:[{grossCents:'100000',...part,
    metadata:{operation,origin:'SP',destination:'SP',...metadata}}]}}],{taxCode},scope);
  return calculateFiscal({competence:'2027-03',regimeCode:'REAL',jurisdiction:{type:'FEDERAL',code:'BR'},items},{...scope.pack,rules:pack.filter(r=>r.taxCode===taxCode)});
};
const goods=(tax:string,metadata:object={},part:object={})=>run('REVENDA',{icmsBaseCents:'100000',icmsCents:tax,...part},{cst:'00',...metadata});

test('ICMS usa o valor da nota e confere a alíquota pela UF de destino',()=>{
  assert.equal(goods('18000').totalTaxCents,'18000');
  assert.equal(goods('18001').totalTaxCents,'18001');
  assert.equal(goods('7000',{destination:'ES'}).totalTaxCents,'7000');
  assert.equal(goods('4000',{destination:'PR'}).totalTaxCents,'4000');
  assert.throws(()=>goods('17000'),/alíquota de ICMS na nota \(17%\)/);
  assert.throws(()=>goods('12000',{destination:'BA'}),/De SP para BA, o pacote aceita 4%, 7%/);
  assert.throws(()=>goods('18000',{origin:'MG'}),/não tem alíquotas de ICMS de/);
  assert.throws(()=>goods('18000',{origin:''}),/UF de origem/);
  assert.throws(()=>goods('40000'),/máximo/);
  assert.throws(()=>goods('18000',{cst:'',csosn:'102'}),/CSOSN/);
  // A reduced base keeps the rate.
  assert.equal(goods('12000',{cst:'20'},{icmsBaseCents:'66667'}).totalTaxCents,'12000');
});
test('ICMS sem débito, substituição e DIFAL ficam explicados na memória',()=>{
  const exempt=run('REVENDA',{},{cst:'40'});
  assert.deepEqual([exempt.totalTaxCents,exempt.lines[0]!.components.note],['0','Isenta']);
  const both=goods('18000',{cst:'10'},{icmsStCents:'5000',icmsDifalCents:'300'});
  assert.deepEqual([both.totalTaxCents,both.lines[0]!.components.separateCents],['18000','5300']);
  assert.throws(()=>run('REVENDA',{},{cst:'00'}),/base específica de ICMS/);
  assert.throws(()=>run('REVENDA',{icmsBaseCents:'100000'},{cst:'00'}),/valor de ICMS/);
});
test('crédito de ICMS depende do que o fornecedor destacou',()=>{
  const buy=(part:object,meta:object)=>run('COMPRA',part,meta);
  assert.equal(buy({icmsBaseCents:'100000',icmsCents:'12000'},{cst:'00',origin:'MG'}).totalCreditsCents,'12000');
  assert.equal(buy({icmsBaseCents:'100000',icmsCents:'18000'},{cst:'60'}).totalCreditsCents,'0');
  assert.equal(buy({icmsSimplesCents:'1360'},{csosn:'101'}).totalCreditsCents,'1360');
  assert.equal(buy({},{csosn:'102'}).totalCreditsCents,'0');
  assert.throws(()=>buy({},{csosn:'101'}),/fornecedor do Simples permite aproveitar/);
  assert.throws(()=>buy({icmsBaseCents:'100000',icmsCents:'12000'},{cst:'00',origin:'SP',destination:'MG'}),/não tem alíquotas de ICMS de MG/);
});
test('ISS retido sai de quem presta e entra para quem toma o serviço',()=>{
  const nfse={issBaseCents:'100000',issCents:'2900'};
  assert.equal(run('SERVICO_PRESTADO',nfse).totalTaxCents,'2900');
  const kept=run('SERVICO_PRESTADO',{...nfse,issWithheldCents:'2900'});
  assert.deepEqual([kept.totalTaxCents,kept.lines[0]!.components.statedTaxCents],['0','2900']);
  assert.equal(run('SERVICO_TOMADO',{...nfse,issWithheldCents:'2900'}).totalTaxCents,'2900');
  assert.equal(run('SERVICO_TOMADO',{}).totalTaxCents,'0');
  assert.equal(run('SERVICO_PRESTADO',{},{issTreatment:'EXEMPT'}).totalTaxCents,'0');
  assert.throws(()=>run('SERVICO_PRESTADO',{...nfse,issWithheldCents:'3000'}),/passa do imposto/);
  assert.throws(()=>run('SERVICO_PRESTADO',{...nfse,issCents:'1000'}),/abaixo do mínimo/);
  assert.equal(run('SERVICO_PRESTADO',{...nfse,issCents:'1000'},{serviceCode:'070201'}).totalTaxCents,'1000');
  assert.throws(()=>run('SERVICO_PRESTADO',{...nfse,issCents:'6000'}),/máximo/);
});
test('ISS não esconde a falta de regra de um tributo federal',()=>{
  const cbs:FiscalRule={code:'CBS',taxCode:'CBS',method:'PERCENTAGE',rateBps:1040,match:{operation:'REVENDA'}};
  const scope={pack:{schemaVersion:1 as const,currency:'BRL' as const,rules:[...rules,cbs]},regime:'REAL'};
  const doc=(operation:string)=>[{id:'d',gross:'100',status:'validated',payload:{items:[{grossCents:'100',metadata:{operation}}]}}];
  assert.throws(()=>batchItems(doc('SERVICO_PRESTADO'),{taxCode:'CBS'},scope),/sem enquadramento/);
  assert.deepEqual(batchItems(doc('REVENDA'),{taxCode:'ISS'},scope),[]);
});
test('pacote e revisão recusam configuração incompleta',()=>{
  rules.forEach(validateLocalRule);
  for(const bad of [{...sale,stateRates:undefined},{...sale,taxCode:'IPI'},{...sale,stateRates:{...stateRates,state:'XX'}},{...service,method:'CREDIT'},
    {...service,minimumRateBps:600},{...taken,balanceTreatment:'CREDIT'},{...service,taxSource:undefined},{...sale,roundingScope:'PERIOD'}])
    assert.throws(()=>validateLocalRule(bad as FiscalRule));
  const raw={items:[{metadata:{operation:'SERVICO_PRESTADO'}}]};
  const {payload}=applyCorrections(raw,[{index:1,field:'issCents',before:'',after:'2900'}],'Conferido no portal');
  assert.equal((payload.items![0] as {issCents?:string}).issCents,'2900');
  assert.throws(()=>applyCorrections(payload,[{index:1,field:'issCents',before:'',after:'1'}],'Trocar'));
});

const others={internalBps:{PR:[1950],BA:[2050],SC:[1700,1200]},interstateBps:1200,reducedBps:700,importedBps:400,reducedFrom:['SP','PR','SC'],reducedTo:['BA','ES']};
test('ICMS de empresa de outro estado usa a alíquota geral dele e a interestadual',()=>{
  const pack=[{...sale,stateRates:{...stateRates,others}},{...purchase,stateRates:{...stateRates,others}}];
  pack.forEach(validateLocalRule);
  const sell=(origin:string,destination:string,tax:string,meta:object={})=>run('REVENDA',{icmsBaseCents:'100000',icmsCents:tax},{cst:'00',origin,destination,...meta},pack).totalTaxCents;
  assert.deepEqual([sell('PR','PR','19500'),sell('PR','BA','7000'),sell('BA','SP','12000'),sell('BA','PR','4000'),sell('SC','SC','12000'),sell('SP','SP','18000')],
    ['19500','7000','12000','4000','12000','18000']);
  assert.throws(()=>sell('PR','PR','12000'),/informe-a na revisão/);
  assert.equal(sell('PR','PR','12000',{internalRateBps:'1200'}),'12000');
  assert.throws(()=>sell('PR','BA','12000'),/o pacote aceita 4%, 7%/);
  assert.throws(()=>sell('GO','GO','19000'),/não tem alíquotas de ICMS de GO/);
  assert.equal(run('COMPRA',{icmsBaseCents:'100000',icmsCents:'7000'},{cst:'00',origin:'SP',destination:'BA'},pack).totalCreditsCents,'7000');
});
test('IPI usa o valor da nota e só dá crédito ao insumo da industrialização',()=>{
  const out:FiscalRule={code:'I',taxCode:'IPI',method:'PERCENTAGE',rateBps:10000,taxRequired:true,match:{operation:'INDUSTRIALIZACAO'},...shared};
  const entry:FiscalRule={code:'J',taxCode:'IPI',method:'CREDIT',rateBps:10000,match:{operation:'COMPRA'},...shared},pack=[out,entry];
  pack.forEach(validateLocalRule);
  const ipi=(operation:string,part:object,metadata:object={})=>{
    const scope={pack:{schemaVersion:1 as const,currency:'BRL' as const,rules:pack},regime:'REAL'};
    const items=batchItems([{id:'d',gross:'100000',status:'validated',payload:{xmlOrigin:true,items:[{grossCents:'100000',...part,metadata:{operation,...metadata}}]}}],{taxCode:'IPI'},scope);
    const r=calculateFiscal({competence:'2027-02',regimeCode:'REAL',jurisdiction:{type:'FEDERAL',code:'BR'},items},scope.pack);
    return [r.totalTaxCents,r.totalCreditsCents];
  };
  const paid={ipiCents:'5000',ipiBaseCents:'100000'};
  assert.deepEqual([ipi('INDUSTRIALIZACAO',paid),ipi('INDUSTRIALIZACAO',{},{ipiCst:'53'}),ipi('COMPRA',{}),ipi('COMPRA',paid,{cfop:'1101'}),ipi('COMPRA',paid,{cfop:'1102'}),
    ipi('COMPRA',paid,{cfop:'5101',ipiCredit:'YES'}),ipi('COMPRA',paid,{cfop:'5101',ipiCredit:'NO'}),ipi('COMPRA',paid,{cfop:'5101',csosn:'101'})],
    [['5000','0'],['0','0'],['0','0'],['0','5000'],['0','0'],['0','5000'],['0','0'],['0','0']]);
  assert.throws(()=>ipi('INDUSTRIALIZACAO',{}),/valor de IPI/);
  assert.throws(()=>ipi('COMPRA',paid,{cfop:'5101'}),/insumo da industrialização/);
});
