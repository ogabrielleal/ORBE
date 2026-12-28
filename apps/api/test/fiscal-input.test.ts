import {test} from 'node:test';
import assert from 'node:assert/strict';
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
test('Correção confere campo, valor anterior e motivo sem sobrescrever o XML',()=>{
  const change={index:1,field:'ncm',before:'11112222',after:'22223333'};
  const corrected=applyCorrections(doc.payload,[change],'Fonte de teste');
  assert.equal(corrected.payload.items![0]?.metadata?.ncm,'22223333');
  assert.equal(item.metadata.ncm,'11112222');
  for(const patch of [{after:'123'},{before:'99999999'},{field:'grossCents'},{index:2}])
    assert.throws(()=>applyCorrections(doc.payload,[{...change,...patch}],'Teste'));
  assert.throws(()=>applyCorrections(doc.payload,[change],' '));
});
