import {productIndex} from '../src/engines/fiscal/product-reference.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {confirmSieg,siegClassifier} from '../src/engines/fiscal/sieg-analysis.js';
import {applyCorrections} from '../src/engines/fiscal/code-corrections.js';
import {classificationRules} from '../src/engines/fiscal/classification.js';
import type {FiscalRulePack} from '../src/engines/fiscal/fiscal.engine.js';

const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const sourceUrl='https://example.invalid/catalog';
const item={description:'Canetas esferograficas azuis',direction:'SAIDA',grossCents:'5000',
  metadata:{cfop:'5102',ncm:'00000000',operation:'REVENDA',csosn:'102'}};
const payload={items:[item]};
const match={operation:'REVENDA',ncm:'96081000'};
const rule={code:'COMERCIO',tax:'DAS',description:'Canetas esferográficas',match,sourceUrl,legalBasis:'Referência sintética'};
const context={regime:'SIMPLES',version:1,pack:'QA',rules:[rule]};
const analyze=(classifier=siegClassifier(context),data=payload)=>classifier('NFE',data,'5000','2026-09-01','document-1');

test('IA local respeita empresa, contexto, URL da versão e vigência do código',()=>{
  const entry={description:rule.description,match:{ncm:match.ncm},legalBasis:rule.legalBasis,sourceUrl,establishmentId:a};
  const pack={rules:[{code:rule.code,match:{operation:'REVENDA'},taxCode:'DAS',classifications:[entry]}]} as unknown as FiscalRulePack;
  const refs=[{url:sourceUrl,title:'Teste'}];
  assert.throws(()=>classificationRules(pack,[],a));
  const catalog=(company:string)=>siegClassifier({...context,rules:classificationRules(pack,refs,company)});
  assert.equal(analyze(catalog(a)).items[0]!.changes[0]!.after,'96081000');
  assert.equal(analyze(catalog(b)).items[0]!.evidence.length,0);
  assert.equal(analyze(catalog(a),{items:[{...item,metadata:{...item.metadata,operation:'COMPRA'}}]}).items[0]!.changes.length,0);
  const index={labels:new Map(),ncm:new Map([['96081000',{start:'2020-01-01',end:'2025-12-31'}]]),classes:new Map()};
  assert.equal(analyze(siegClassifier({...context,index})).items[0]!.changes.length,0);
});
test('A descrição exata sem regra própria mostra a referência oficial e exige justificativa',async()=>{
  const index=await productIndex();
  const classifier=siegClassifier({...context,index,rules:[]});
  const direct={items:[{...item,description:'Canetas esferográficas'}]};
  const analysis=analyze(classifier,direct);
  const suggestion=analysis.items[0]!;
  assert.equal(suggestion.evidence[0]?.tax,'NCM');
  assert.equal(suggestion.changes[0]?.after,'96081000');
  assert.ok(suggestion.issues.length);
  const corrected=applyCorrections(direct,suggestion.changes,'Conferido').payload;
  assert.throws(()=>confirmSieg(analysis,'NFE',corrected,'5000',{key:analysis.key,reasons:{}}),/Item 1/);
  assert.equal(analyze(classifier).items[0]!.evidence.length,0);
});
test('Conflito, fonte ausente ou descrição genérica exigem análise manual',()=>{
  const conflict=analyze(siegClassifier({...context,rules:[rule,{...rule,match:{...match,ncm:'40169200'}}]}));
  assert.ok(conflict.items[0]!.ambiguous);
  assert.deepEqual(conflict.items[0]!.changes,[]);
  assert.equal(analyze(siegClassifier({...context,rules:[{...rule,sourceUrl:undefined}]})).items[0]!.evidence.length,0);
  assert.equal(analyze(undefined,{items:[{...item,description:'PRODUTO'}]}).items[0]!.changes.length,0);
  const corrected=applyCorrections(payload,analyze().items[0]!.changes,'Teste').payload;
  assert.throws(()=>confirmSieg(conflict,'NFE',corrected,'5000',{key:conflict.key,reasons:{}}),/Item 1/);
  const manual=confirmSieg(conflict,'NFE',corrected,'5000',{key:conflict.key,reasons:{1:'Base de teste'}});
  assert.deepEqual(manual,[{index:1,accepted:false,reason:'Base de teste'}]);
});
test('A revisão pertence à nota e versão corretas e não modifica o XML normalizado de origem',()=>{
  const first=analyze(),next=analyze(siegClassifier({...context,version:2}));
  const corrected=applyCorrections(payload,first.items[0]!.changes,'Fonte conferida').payload;
  const reviewed={key:first.key,reasons:{}};
  assert.equal(confirmSieg(first,'NFE',corrected,'5000',reviewed)[0]!.accepted,true);
  assert.equal(item.metadata.ncm,'00000000');
  assert.throws(()=>confirmSieg(first,'NFE',payload,'5000',reviewed),/provisória/);
  assert.throws(()=>confirmSieg(next,'NFE',corrected,'5000',reviewed),/Atualize/);
  const other=siegClassifier(context)('NFE',payload,'5000','2026-09-01','document-2');
  assert.throws(()=>confirmSieg(other,'NFE',corrected,'5000',reviewed),/Atualize/);
});
