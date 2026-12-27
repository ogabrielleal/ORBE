import {dasBreakdown} from '../src/engines/fiscal/fiscal.engine.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {documentItems,publicSources} from '../src/engines/fiscal/document-review.js';
import {validateFiscalDocumentBatch,type FiscalDocumentInput} from '../src/engines/department-operations.js';

test('itens de uma prestação preservam zero, ausência e origem, sem dados privados',()=>{
  const review=documentItems({secret:'privado',items:[{grossCents:'100',metadata:{serviceCode:'0101'},issCents:'0'},{grossCents:200}]},'300');
  assert.equal(review.balanced,true);
  assert.equal(review.items[0]?.serviceCode,'0101');
  assert.equal(review.items[0]?.iss,'0');
  assert.equal(review.items[1]?.iss,null);
  assert.equal(review.items[1]?.index,2);
  assert.ok(!JSON.stringify(review).includes('privado'));
  const legacy=documentItems({metadata:{operation:'REVENDA'}},'1900');
  assert.equal(legacy.explicit,false);
  assert.equal(legacy.items[0]?.gross,'1900');
  assert.equal(documentItems({status:'cancelada'},'0').cancelled,true);
});
test('novos lotes exigem soma exata sem perdas de centavos e rejeitam quantidades negativas',()=>{
  const doc:FiscalDocumentInput={sourceDocumentId:'arquivo',documentType:'NFE',documentKey:'nota-001',issuedAt:'2026-01-02',competence:'2026-01',grossAmountCents:'300',contentHash:'a'.repeat(64)};
  const check=(items:unknown[])=>validateFiscalDocumentBatch('2026-01',[{...doc,normalizedPayload:{items}}]);
  assert.equal(check([{grossCents:'200'},{grossCents:100}]).length,1);
  assert.throws(()=>check([{grossCents:299}]),/soma/);
  assert.throws(()=>check([{grossCents:300,quantityMilli:-1}]),/quantidades/);
  assert.throws(()=>check([]),/itens/);
});
test('fontes do pacote só aceitam links HTTPS sem credenciais',()=>{
  const references=publicSources(['javascript:void(0)','https://user:pass@example.org','https://www.planalto.gov.br'].map(url=>({title:'Lei',url})));
  assert.equal(references.length,1);
  assert.equal(references[0]?.url,'https://www.planalto.gov.br/');
});

test('partilha do DAS fecha centavos e recusa percentuais incompletos',()=>{
  const allocation=dasBreakdown(10001n,{IRPJ:5000,CSLL:3000,ISS:2000});
  assert.equal(allocation.dasIRPJCents,'5001');
  assert.equal(Object.values(allocation).reduce((s,v)=>s+BigInt(v),0n),10001n);
  assert.throws(()=>dasBreakdown(100n,{IRPJ:5000,ISS:1000}),/partilha/);
  assert.throws(()=>dasBreakdown(100n,{INVALIDO:10000}),/partilha/);
});
