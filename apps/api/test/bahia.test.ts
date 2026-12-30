import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {batchItems} from '../src/engines/fiscal/batch-items.js';
import {applyCorrections} from '../src/engines/fiscal/code-corrections.js';
import {calculateFiscal,type FiscalRulePack} from '../src/engines/fiscal/fiscal.engine.js';
import {checkCityRate,cityRates,serviceItem} from '../src/engines/fiscal/local-rates.js';
import {ratesOn} from '../src/engines/fiscal/local-taxes.js';
import {loadsOf,validateSubstitution} from '../src/engines/fiscal/substitution.js';

// The drafts of 2027 themselves, so that a change in the table of rates is tested too.
const packs=Object.fromEntries(['real','presumido','simples'].map(name=>[name.toUpperCase(),
  JSON.parse(readFileSync(new URL('../../../docs/regras-2027/'+name+'-mar-dez.json',import.meta.url),'utf8')).rules as FiscalRulePack]));
function run(regime:string,taxCode:string,metadata:object,values:object={},issued='2027-03-20',inputs:object={}){
  const pack=packs[regime]!;
  const items=batchItems([{id:'d',gross:'100000',status:'validated',issued,payload:{xmlOrigin:true,items:[{grossCents:'100000',direction:'ENTRADA',...values,
    metadata:{operation:'COMPRA',origin:'GO',destination:'BA',...metadata}}]}}],{taxCode,rbt12Cents:'35000000',sublimitStatus:regime==='SIMPLES'?'WITHIN':undefined,...inputs},{pack,regime});
  return items.length?calculateFiscal({competence:'2027-03',regimeCode:regime,jurisdiction:{type:'FEDERAL',code:'BR'},items},{...pack,rules:pack.rules.filter(r=>r.taxCode===taxCode)}):null;
}
const paid=(cents:number)=>({icmsBaseCents:'100000',icmsCents:String(cents)}),normal={cst:'00'},small={csosn:'102'};

test('antecipação parcial da Bahia usa a diferença sem margem e respeita a origem',()=>{
  // 1.000,00 x 20,5% less 12%, 7% from the Southeast or 4% on imported goods.
  assert.equal(run('REAL','ANTECIPACAO',normal,paid(12000))!.totalTaxCents,'8500');
  assert.equal(run('PRESUMIDO','ANTECIPACAO',{...normal,origin:'SP'},paid(7000))!.totalTaxCents,'13500');
  assert.equal(run('REAL','ANTECIPACAO',{...normal,origin:'SP',goodsOrigin:'1'},paid(4000))!.totalTaxCents,'16500');
  const line=run('SIMPLES','ANTECIPACAO',{...small,origin:'SP'})!.lines[0]!;
  assert.deepEqual([line.taxCents,line.components.onTimeCents,line.components.partial,line.components.assumedUse],['13500','10800',1,1]);
  assert.equal(run('SIMPLES','ANTECIPACAO',{...small,purchaseUse:'RESALE'})!.lines[0]!.components.assumedUse,undefined);
  assert.equal(run('SIMPLES','ANTECIPACAO',{...small,origin:'BA'})!.totalTaxCents,'0');
});
test('produto em substituição paga a antecipação total com margem ajustada',()=>{
  // 1.000,00 x 1,40 x 0,93 / 0,795 x 20,5% - 70,00
  const total=run('REAL','ANTECIPACAO',{...normal,origin:'SP',stMarginBps:'4000'},paid(7000))!;
  assert.deepEqual([total.totalTaxCents,total.lines[0]!.baseCents,total.lines[0]!.components.partial],['26574','163774',undefined]);
});
test('carga menor do RICMS só entra na antecipação parcial depois de confirmada',()=>{
  const line=(meta:object,issued?:string)=>run('REAL','ANTECIPACAO',{...normal,origin:'SP',...meta},paid(7000),issued)!.lines[0]!;
  // Nails: 20,5% until confirmed, then 12%. 1.000,00 x 12% - 70,00.
  const open=line({ncm:'73170020'});
  assert.equal(open.taxCents,'13500');assert.match(String(open.components.possibleLoad),/^12% \(RICMS\/BA, art\. 266, II\)$/);
  const done=line({ncm:'73170020',internalRateBps:'1200'});
  assert.deepEqual([done.taxCents,done.components.possibleLoad,done.components.unlistedRate],['5000',undefined,undefined]);
  assert.match(String(done.components.note),/carga de 12% \(RICMS\/BA, art\. 266, II\)/);
  // The rate of the table confirms that there is no benefit. A load above the credit never turns into a refund.
  assert.equal(line({ncm:'73170020',internalRateBps:'2050'}).components.possibleLoad,undefined);
  assert.equal(line({ncm:'28362010',internalRateBps:'400'}).taxCents,'0');
  // Fish have a load, but not salmon. A rate without a known load is flagged.
  assert.ok(line({ncm:'03029100'}).components.possibleLoad===undefined&&line({ncm:'03027200'}).components.possibleLoad);
  assert.equal(line({ncm:'03021400'}).components.possibleLoad,undefined);
  assert.equal(line({ncm:'22030000',internalRateBps:'900'}).components.unlistedRate,1);
  assert.equal(line({ncm:'22030000'}).components.unlistedRate,undefined);
  const simples=run('SIMPLES','ANTECIPACAO',{...small,origin:'SP',ncm:'73170020',internalRateBps:'1200'})!.lines[0]!;
  assert.deepEqual([simples.taxCents,simples.components.onTimeCents],['5000','4000']);
});
test('carga menor respeita a vigência e recusa cadastro incompleto',()=>{
  const loads=[{bps:900,ncm:['9004'],basis:'x',to:'2028-12-31'}];
  assert.deepEqual([loadsOf(loads,'9004.10.00','2028-12-31').length,loadsOf(loads,'90041000','2029-01-01').length,loadsOf(loads,'','2027-01-01').length],[1,0,0]);
  const rule=structuredClone(packs.REAL!.rules.find(r=>r.purchaseAdvance)!);
  validateSubstitution(rule);
  for(const bad of [[],[{bps:0,ncm:['9004'],basis:'x'}],[{bps:900,ncm:[],basis:'x'}],[{bps:900,ncm:['9004'],basis:' '}],[{bps:900,ncm:['9004'],basis:'x',to:'2028'}]]){
    rule.purchaseAdvance!.partial!.loads=bad;assert.throws(()=>validateSubstitution(rule),/substituição tributária/);
  }
});
test('destino da compra separa antecipação, DIFAL e crédito',()=>{
  const values=paid(12000);
  for(const purchaseUse of ['USE','ASSET','INPUT'])assert.equal(run('REAL','ANTECIPACAO',{...normal,purchaseUse},values)!.totalTaxCents,'0');
  // Double base: (1.000,00 - 120,00) / 0,795 x 8,5%
  assert.equal(run('REAL','DIFAL',{...normal,purchaseUse:'USE'},values)!.totalTaxCents,'9409');
  assert.equal(run('REAL','DIFAL',{...normal,purchaseUse:'ASSET'},values)!.totalTaxCents,'9409');
  assert.equal(run('REAL','DIFAL',normal,values)!.totalTaxCents,'0');
  assert.equal(run('SIMPLES','DIFAL',{...small,cfop:'2556'})!.totalTaxCents,'8500');
  assert.equal(run('SIMPLES','DIFAL',{...small,purchaseUse:'ASSET'})!.totalTaxCents,'0');
  assert.equal(run('REAL','ICMS',normal,values)!.totalCreditsCents,'12000');
  assert.equal(run('REAL','ICMS',{...normal,purchaseUse:'USE'},values)!.totalCreditsCents,'0');
});
test('Simples impedido de usar o DAS segue a regra normal da Bahia',()=>{
  const out=(tax:string,meta:object)=>run('SIMPLES',tax,{...normal,...meta},paid(12000),undefined,{sublimitStatus:'EXCEEDED'});
  const line=out('ANTECIPACAO',{})!.lines[0]!;
  assert.deepEqual([line.taxCents,line.components.creditable,line.components.onTimeCents],['8500',1,undefined]);
  assert.equal(out('DIFAL',{purchaseUse:'ASSET'})!.totalTaxCents,'9409');
  assert.equal(out('DIFAL',{destination:'SP',origin:'MG'}),null);
});
test('regra de um estado não vale para outro',()=>{
  assert.equal(run('REAL','DIFAL',{...normal,destination:'SP',origin:'MG'},paid(12000)),null);
  assert.equal(run('SIMPLES','DIFAL',{...small,destination:'SP',origin:'MG'})!.totalTaxCents,'6000');
  assert.throws(()=>run('SIMPLES','DIFAL',{...small,destination:'PE'}),/só tem o DIFAL de SP e BA/);
  assert.throws(()=>run('REAL','ANTECIPACAO',{...normal,destination:undefined}),/UF de destino/);
});
test('alíquota muda pela data da nota',()=>{
  const sale=(bps:number,issued:string)=>run('REAL','ICMS',{operation:'REVENDA',cst:'00',origin:'MS',destination:'MS'},{direction:'SAIDA',...paid(bps*10)},issued)!.totalTaxCents;
  assert.deepEqual([sale(1700,'2027-03-10'),sale(1900,'2027-03-11')],['17000','19000']);
  assert.throws(()=>sale(1900,'2027-03-10'),/alíquota de ICMS/);
  assert.throws(()=>sale(1700,'2027-03-11'),/alíquota de ICMS/);
  assert.deepEqual(ratesOn([1200,{bps:1700,to:'2027-03-10'},{bps:1900,from:'2027-03-11'}]),[1200,1700,1900]);
  const bahia=(bps:number)=>run('REAL','ICMS',{operation:'REVENDA',cst:'00',origin:'BA'},{direction:'SAIDA',...paid(bps*10)})!.totalTaxCents;
  assert.deepEqual([bahia(2050),bahia(3800)],['20500','38000']);
  assert.throws(()=>bahia(1800),/alíquota de ICMS/);
});
test('ISS do município só gera aviso',async()=>{
  const table=await cityRates();
  assert.equal(table.size,417);
  const check=(cityCode:string|undefined,serviceCode:string,tax:number)=>checkCityRate(table,{amountCents:'100000',stated:{totalCents:String(tax),...(cityCode?{cityCode}:{})},metadata:{serviceCode}});
  // Salvador: 5%, health at 3% and hairdressers at 2%.
  assert.deepEqual([check('2927408','010101',5000),check('2927408','4.03',3000),check('2927408','06.01',2000),check('2927408','010101',2000)],['ok','ok','ok','different']);
  assert.deepEqual([check('2901908','1.01',5000),check(undefined,'1.01',5000),check('3550308','1.01',5000)],['unknown','unknown','unknown']);
  // Brumado has no rate for health services in the registry.
  assert.equal(check('2904605','4.03',2000),'unknown');
  assert.deepEqual(['070201','07.02','7.02','702','7.02.01'].map(serviceItem),Array(5).fill('7.02'));
  assert.equal(serviceItem('12345678'),'');
});
test('revisão aceita só destinos conhecidos',()=>{
  const raw={items:[{grossCents:'1',metadata:{}}]},change=(after:string)=>[{index:1,field:'purchaseUse',before:'',after}];
  assert.equal((applyCorrections(raw,change('USE'),'Uso e consumo').payload as any).items[0].metadata.purchaseUse,'USE');
  assert.throws(()=>applyCorrections(raw,change('OUTRO'),'x'));
});
