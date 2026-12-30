import {test} from 'node:test';
import assert from 'node:assert/strict';
import {transitionIssue,verifyAssessments,type FiscalSnapshot} from '../src/engines/fiscal/verification.js';
import {classificationRules} from '../src/engines/fiscal/classification.js';
import {batchItems} from '../src/engines/fiscal/batch-items.js';
import {applyCorrections} from '../src/engines/fiscal/code-corrections.js';
import {calculateFiscal} from '../src/engines/fiscal/fiscal.engine.js';
const item={grossCents:'10000',icmsBaseCents:'6500',reformBaseCents:'9000',pisBaseCents:'0',isBaseCents:'8500',
  metadata:{operation:'VENDA',taxClass:'000001',reformCst:'000',isClass:'111111',ncm:'11112222'}};
const doc={id:'D1',status:'validated',gross:'10000',payload:{xmlOrigin:true,items:[item]}};
test('O lote separa bases de IBS/CBS, ICMS, PIS e IS e preserva o zero',()=>{
  const read=(taxCode:string)=>batchItems([doc],{taxCode})[0]!;
  assert.equal(read('ICMS').amountCents,'6500');
  assert.equal(read('PIS').amountCents,'0');
  assert.equal(read('IS').metadata?.taxClass,'111111');
  assert.equal(read('IS').amountCents,'8500');
  assert.equal(read('CBS').amountCents,'9000');
  const result=calculateFiscal({competence:'2026-04',regimeCode:'X',jurisdiction:{type:'FEDERAL',code:'BR'},items:[read('IBS')]},
    {schemaVersion:1,currency:'BRL',rules:[{code:'TEST',method:'IBS',taxCode:'IBS',match:{taxClass:'000001',reformCst:'000'},stateRateBps:100,municipalRateBps:100}]});
  assert.equal(result.totalTaxCents,'180');
  assert.throws(()=>batchItems([{...doc,payload:{xmlOrigin:true,items:[{...item,reformBaseCents:undefined}]}}],{taxCode:'CBS'}),/base específica/);
});
test('XML sem base de ICMS não presume o bruto e a classe de IBS não serve ao IS',()=>{
  const onlyIbs={...item,icmsBaseCents:undefined,metadata:{operation:'VENDA',taxClass:'000001'}};
  const xml={...doc,payload:{xmlOrigin:true,items:[onlyIbs]}};
  assert.throws(()=>batchItems([xml],{taxCode:'ICMS'}),/base específica de ICMS/);
  assert.equal(batchItems([xml],{taxCode:'IS'})[0]?.metadata?.taxClass,undefined);
  assert.equal(batchItems([doc],{})[0]?.metadata?.isClass,'111111');
  const manual={...doc,payload:{items:[onlyIbs]}};
  assert.equal(batchItems([manual],{taxCode:'ICMS'})[0]?.amountCents,'10000');
  assert.equal(batchItems([manual],{taxCode:'IS'})[0]?.metadata?.taxClass,'000001');
});
test('Lote misto separa as operações definidas pelo pacote e barra itens sem cobertura',()=>{
  const scope={regime:'TEST',pack:{schemaVersion:1 as const,currency:'BRL' as const,rules:[
    {code:'A',taxCode:'ICMS',method:'PERCENTAGE' as const,rateBps:100,match:{operation:'VENDA'}},
    {code:'B',taxCode:'ISS',method:'PERCENTAGE' as const,rateBps:200,match:{operation:'SERVICO',serviceCode:'12'}}
  ]}};
  const service={...doc,id:'D2',payload:{xmlOrigin:true,items:[{grossCents:'10000',issBaseCents:'7500',metadata:{operation:'SERVICO',serviceCode:'12'}}]}};
  const lines=(taxCode:string)=>batchItems([doc,service],{taxCode},scope);
  assert.deepEqual(lines('ICMS').map(r=>r.lineId),['D1-1']);
  assert.deepEqual(lines('ISS').map(r=>r.lineId),['D2-1']);
  service.payload.items[0]!.metadata.serviceCode='13';
  assert.throws(()=>lines('ICMS'),/sem enquadramento/);
});
test('Catálogo de produtos exige referência da versão e não altera seletores de cálculo',()=>{
  const source={url:'https://example.invalid/lei',title:'Fonte de teste'};
  const entry={description:'Produto de teste',match:{ncm:'12345678'},legalBasis:'Artigo sintético',sourceUrl:source.url};
  const pack={schemaVersion:1 as const,currency:'BRL' as const,rules:[
    {code:'A',taxCode:'DAS',method:'PERCENTAGE' as const,rateBps:100,match:{operation:'VENDA'},classifications:[entry]}
  ]};
  assert.equal(classificationRules(pack,[source])[0]!.match.ncm,'12345678');
  assert.deepEqual(pack.rules[0]!.match,{operation:'VENDA'});
  assert.throws(()=>classificationRules(pack,[]),/fonte/);
  const a='2d05a151-7a09-4459-be74-29793785c368';
  const scoped={...pack,rules:[{...pack.rules[0]!,classifications:[{...entry,establishmentId:a}]}]};
  assert.equal(classificationRules(scoped,[source],a)[0]?.match.ncm,'12345678');
  assert.equal(classificationRules(scoped,[source],'different')[0]?.match.ncm,undefined);
  entry.match.ncm='12';
  assert.throws(()=>classificationRules(pack,[source]),/campos/);
});
test('IS por unidade exige quantidade e não presume base monetária',()=>{
  const pack={schemaVersion:1 as const,currency:'BRL' as const,rules:[
    {code:'A',taxCode:'IS',method:'SELECTIVE' as const,unit:'UN',unitCents:'125',match:{operation:'VENDA',taxClass:'111111'}}
  ]};
  const xml={...doc,payload:{xmlOrigin:true,items:[{...item,isBaseCents:undefined,quantityMilli:'3000',unit:'UN'}]}};
  const items=batchItems([xml],{taxCode:'IS'},{pack,regime:'TEST'});
  assert.equal(items[0]?.amountCents,'0');
  assert.equal(calculateFiscal({competence:'2026-04',regimeCode:'TEST',jurisdiction:{type:'FEDERAL',code:'BR'},items},pack).totalTaxCents,'375');
});
test('Correção confere campo, valor anterior e motivo sem sobrescrever o XML',()=>{
  const change={index:1,field:'ncm',before:'11112222',after:'22223333'};
  const corrected=applyCorrections(doc.payload,[change],'Fonte de teste');
  assert.equal(corrected.payload.items![0]?.metadata?.ncm,'22223333');
  assert.equal(item.metadata.ncm,'11112222');
  for(const patch of [{after:'123'},{before:'99999999'},{field:'grossCents'},{index:2}])
    assert.throws(()=>applyCorrections(doc.payload,[{...change,...patch}],'Teste'));
  assert.throws(()=>applyCorrections(doc.payload,[change],' '));
  const fill={index:1,field:'issBaseCents',before:'',after:'1000'};
  assert.equal(applyCorrections(doc.payload,[fill],'Fonte').payload.items![0]?.issBaseCents,'1000');
  for(const patch of [{after:'-1'},{field:'icmsBaseCents'},{field:'pisBaseCents'},{after:'9.25'}])
    assert.throws(()=>applyCorrections(doc.payload,[{...fill,...patch}],'Fonte'));
});

test('Transição de 2026 separa Simples, regime regular e início do IS',()=>{
  for(const tax of ['IBS','CBS']){
    assert.match(transitionIssue('2026-12','Simples Nacional',tax)!,/348/);
    assert.equal(transitionIssue('2026-12','REAL',tax),undefined);
    assert.match(transitionIssue('2027-01','SIMPLES',tax)!,/março de 2027/);
  assert.match(transitionIssue('2027-02','REAL',tax)!,/teste/);
  assert.equal(transitionIssue('2027-03','SIMPLES',tax),undefined);
  assert.equal(transitionIssue('2027-03','REAL',tax),undefined);
  }
  assert.match(transitionIssue('2026-12','REAL','IS')!,/2027/);
  assert.match(transitionIssue('2027-02','REAL','IS')!,/março de 2027/);
  assert.equal(transitionIssue('2027-03','REAL','IS'),undefined);
  assert.equal(transitionIssue('2026-01','SIMPLES','DAS'),undefined);
});
test('Conferência reexecuta cada versão, confere centavos, empresa e segregação',()=>{
  const ctx={company:'A',month:'2026-02',regime:'REAL',pack:'F',jurisdictionType:'FEDERAL',jurisdictionCode:'BR'};
  const input={competence:ctx.month,establishmentId:'A',regimeCode:'REAL',jurisdiction:{type:'FEDERAL' as const,code:'BR'},
    items:[{ruleCode:'CBS1',lineId:'A1',metadata:{taxClass:'000001'},amountCents:'100000'}]};
  const rules={schemaVersion:1 as const,currency:'BRL' as const,rules:[{code:'CBS1',method:'CBS' as const,taxCode:'CBS',match:{taxClass:'000001'},rateBps:90}]};
  const row:FiscalSnapshot={id:'1',status:'approved',pack:'F',version:1,authorized:true,tax:'900',input,
    stored:calculateFiscal(input,rules),rules,sources:[{url:'https://www.planalto.gov.br/',title:'Fonte'}]};
  const review=(patch:Partial<FiscalSnapshot>)=>verifyAssessments(ctx,[{...row,...patch}])[0]!;
  assert.deepEqual(review({}).issues,[]);
  for(const patch of [{tax:'901'},{input:{...input,establishmentId:'B'}},{authorized:false},{status:'requires_review'},{sources:[]}])
    assert.ok(review(patch).issues.length);
});

test('Cenário de referência de 2026 em regime regular confere os valores antes do recolhimento',()=>{
  // LC 214, arts. 343 e 346. Valores de conferência antes de compensação ou dispensa.
  const xml={...doc,payload:{xmlOrigin:true,items:[{...item,reformBaseCents:'10000'}]}};
  const context={competence:'2026-04',regimeCode:'REAL',jurisdiction:{type:'FEDERAL' as const,code:'BR'}};
  const cases=[
    {code:'REGULAR_IBS',taxCode:'IBS',method:'IBS' as const,stateRateBps:10,municipalRateBps:0},
    {code:'REGULAR_CBS',taxCode:'CBS',method:'CBS' as const,rateBps:90}
  ];
  for(const entry of cases){
    const rule={...entry,match:{taxClass:'000001',reformCst:'000'}};
    const items=batchItems([xml],{taxCode:rule.taxCode});
    const calculated=calculateFiscal({...context,items},{schemaVersion:1,currency:'BRL',rules:[rule]});
    assert.equal(calculated.totalTaxCents,rule.taxCode==='IBS'?'10':'90');
    assert.equal(calculated.requiresTechnicalReview,true);
    assert.ok(transitionIssue(context.competence,'SIMPLES',rule.taxCode));
  }
});

test('Edição manual troca valores e textos só com o valor anterior correto',()=>{
  const base={items:[{description:'PROD A',grossCents:'1000',icmsCents:'180',metadata:{operation:'VENDA'}}]};
  const fix=(field:string,before:string,after:string)=>applyCorrections(base,[{index:1,field,before,after}],'Conferido no DANFE').payload.items![0] as Record<string,unknown>;
  assert.equal(fix('icmsCents','180','120').icmsCents,'120');
  assert.equal('icmsCents' in fix('icmsCents','180',''),false);
  assert.equal(fix('grossCents','1000','900').grossCents,'900');
  assert.equal(fix('description','PROD A','Produto A').description,'Produto A');
  assert.equal((fix('operation','VENDA','REVENDA').metadata as Record<string,string>).operation,'REVENDA');
  assert.equal(base.items[0]!.icmsCents,'180');
  for(const [field,before,after] of [['icmsCents','','120'],['icmsCents','180','-1'],['grossCents','1000',''],['description','PROD A',''],['description','PROD A','<b>'],['description','OUTRO','X']] as const)
    assert.throws(()=>fix(field,before,after));
});
