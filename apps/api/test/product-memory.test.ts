import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compare,describe,shortens} from '../src/engines/fiscal/abbreviations.js';
import {checkCodes,validGtin} from '../src/engines/fiscal/code-rules.js';
import {documentItems} from '../src/engines/fiscal/document-review.js';
import {conditionKey,productScope,recall,rowCodes,type Decision} from '../src/engines/fiscal/product-memory.js';
import {productIndex} from '../src/engines/fiscal/product-reference.js';
import {confirmSieg,siegClassifier} from '../src/engines/fiscal/sieg-analysis.js';

const pen='Canetas esferográficas',eraser='Borrachas de apagar',day='2026-09-01';
const sourceUrl='https://example.invalid/catalog';
type Input={description?:string;sku?:string;gtin?:string;direction?:string;crt?:string;idDest?:string;metadata?:Record<string,string>};
const base={operation:'REVENDA',cfop:'5102',ncm:'96081000',csosn:'102',origin:'SP',destination:'SP'};
const make=({metadata,crt,idDest,...item}:Input={})=>({crt,idDest,items:[{description:'CANETA ESF AZUL',sku:'P1',direction:'SAIDA',grossCents:'100',...item,metadata:{...base,...metadata}}]});
const rowOf=(input:Input={})=>documentItems(make(input),'100').items[0]!;
const key='3526'+'0'.repeat(40);
const catalog=(description:string,ncm:string)=>({code:'COMERCIO',tax:'DAS',description,match:{operation:'REVENDA',ncm},sourceUrl,legalBasis:'Referência sintética'});
const context={pack:'QA',version:1,regime:'SIMPLES',rules:[catalog(pen,'96081000'),catalog(eraser,'40169200')]};

test('Descrições abreviadas encontram o produto sem inventar quando há dúvida',()=>{
  const match=(text:string,sample:string)=>compare(describe(text),describe(sample));
  for(const text of ['CANETA ESFEROG AZUL','CAN ESF AZ','CANETA ESF. AZUL CX50','CNT ESF PRETA 12UN'])assert.ok(match(text,pen)?.expanded.length,text);
  assert.ok(match('BORR APAGAR ESC',eraser)?.expanded.length);
  assert.deepEqual(match('CANETA ESFEROGRAFICA AZUL',pen),{similarity:100,expanded:[]});
  assert.equal(match('CANETA',pen),undefined);
  assert.equal(match('PECA DIV',pen),undefined);
  assert.equal(match('CERVEJA LATA 350ML',pen),undefined);
  // Quantity counts when the example states it.
  assert.ok(match('PAPEL A4 75G','Papel A4 75g')!.similarity>(match('PAPEL A4 90G','Papel A4 75g')?.similarity??0));
  assert.equal(shortens('sal','salgado',word=>word==='sal'),false);
  // One abbreviation for two words of the same example is not resolved.
  assert.equal(match('CAN PVC','Caneca canaleta pvc'),undefined);
});
test('Abreviação sugere o código e pede confirmação; produtos concorrentes não geram sugestão',()=>{
  const read=(rules=context.rules,ncm='22030000')=>siegClassifier({...context,rules})('NFE',make({metadata:{ncm}}),'100',day,key).items[0]!;
  const item=read();
  assert.equal(item.changes[0]?.after,'96081000');
  assert.match(item.issues.join(),/abreviada interpretada/);
  const doubt=read([...context.rules,catalog('Caneta esfera metálica','73269090'),catalog('Caneta esfera','73269090')]);
  assert.ok(doubt.ambiguous);assert.deepEqual(doubt.changes,[]);
});
test('Regras entre códigos usam a data e apontam a fonte',async()=>{
  const index=await productIndex();
  const rules=(input:Input,over:{model?:string;regime?:string;day?:string}={})=>checkCodes(rowOf(input),{model:'NFE',day,regime:'SIMPLES',index,...over}).map(c=>c.level+':'+c.rule);
  assert.deepEqual(rules({}),[]);
  assert.deepEqual(rules({idDest:'2'}),['error:CFOP_DESTINO']);
  assert.deepEqual(rules({metadata:{destination:'RJ'}}),['alert:CFOP_DESTINO']);
  assert.deepEqual(rules({idDest:'1',metadata:{destination:'RJ'}}),[]);
  assert.deepEqual(rules({metadata:{cfop:'5999'}}),['error:CFOP_TABELA']);
  assert.deepEqual(rules({metadata:{operation:'DEVOLUCAO DE COMPRA'}}),['alert:CFOP_DEVOLUCAO']);
  assert.deepEqual(rules({metadata:{operation:'DEVOLUCAO DE COMPRA',cfop:'5202'}}),[]);
  assert.deepEqual(rules({metadata:{cfop:'5405'}}),['alert:CFOP_ST']);
  assert.deepEqual(rules({metadata:{cfop:'5405',csosn:'500'}}),['alert:CEST_AUSENTE']);
  assert.deepEqual(rules({crt:'3'}),['error:REGIME','alert:REFORMA_AUSENTE']);
  assert.deepEqual(rules({crt:'2',metadata:{csosn:'',cst:'000'}}),[]);
  assert.deepEqual(rules({},{regime:'REAL',day:'2025-12-31'}),['alert:REGIME']);
  assert.deepEqual(rules({metadata:{ncm:'99999999'}}),['error:NCM_TABELA','alert:NCM_DESCRICAO']);
  assert.deepEqual(rules({metadata:{ncm:'22030000'}}),['alert:NCM_DESCRICAO']);
  assert.deepEqual(rules({metadata:{cest:'9999999'}}),['error:CEST_TABELA']);
  const cest=[...index.cest!].find(([,v])=>v.ncm.length===1&&v.ncm[0]!.startsWith('2203'))![0];
  assert.deepEqual(rules({metadata:{cest}}),['alert:CEST_NCM']);
  assert.deepEqual(rules({metadata:{taxClass:'000001',reformCst:'200'}}),['error:REFORMA_CST']);
  assert.deepEqual(rules({metadata:{taxClass:'000001',reformCst:'000'}}),[]);
  assert.deepEqual(rules({idDest:'3',metadata:{cfop:'7102',taxClass:'000001',reformCst:'000'}}),['alert:EXPORTACAO']);
  assert.deepEqual(rules({metadata:{taxClass:'200003',reformCst:'200'}}),['alert:REFORMA_ANEXO']);
  assert.deepEqual(rules({gtin:'7891234567890'}),['alert:GTIN']);
  assert.deepEqual(rules({metadata:{cfop:'5999'}},{model:'NFSE'}),[]);
  assert.ok(validGtin('4006381333931'));assert.ok(!validGtin('4006381333930'));assert.ok(!validGtin('0000000000000'));
  for(const check of checkCodes(rowOf({crt:'3',metadata:{cfop:'5999'}}),{model:'NFE',day,index}))assert.match(check.url,/^https:\/\/.+gov\.br\//);
});

const wrong={ncm:'22030000'},right={...rowCodes(rowOf())};
function decide(input:Input={},over:Partial<Decision>={}):Decision{
  const row=rowOf({...input,metadata:{...wrong,...input.metadata}}),scope=productScope(row,'NFE','SIMPLES',key)!;
  return {id:'11111111-0000-4000-8000-000000000000',product:scope.product,conditions:scope.conditions,before:rowCodes(row),codes:right,alerts:[],
    basis:'Conferido com o cadastro do produto',sourceUrl:'',validFrom:'2026-09-01',validTo:'2026-12-31',approvedAt:'2026-09-10',...over};
}
test('A decisão aprovada é reutilizada apenas quando todas as condições são iguais',async()=>{
  const index=await productIndex();
  const analyze=(memory:Decision[],input:Input={},date=day,rules=[] as typeof context.rules,documentKey=key)=>
    siegClassifier({...context,rules,index,memory})('NFE',make({...input,metadata:{...wrong,...input.metadata}}),'100',date,documentKey);
  const analysis=analyze([decide()]),item=analysis.items[0]!;
  assert.deepEqual(item.issues,[]);
  assert.deepEqual(item.changes,[{index:1,field:'ncm',before:'22030000',after:'96081000'}]);
  assert.equal(confirmSieg(analysis,'NFE',make(),'100',{key:analysis.key,reasons:{}})[0]!.accepted,true);
  // Already correct at the source: nothing to change, still recognised.
  assert.deepEqual(analyze([decide()],{metadata:{ncm:'96081000'}}).items[0]!.changes,[]);
  const changed:[Input,RegExp,string?][]=[[{description:'CANETA ESF VERMELHA'},/descrição/],[{metadata:{destination:'RJ',cfop:'6102'}},/UF de destino, códigos/],
    [{metadata:{operation:'BONIFICACAO'}},/natureza/],[{metadata:{ncm:'40169200'}},/códigos/],[{},/vigência/,'2027-01-02']];
  for(const [input,why,date] of changed){
    const next=analyze([decide()],input,date).items[0]!;
    assert.match(next.issues.join(),/Há decisão aprovada para este produto, mas mudou/);assert.match(next.issues.join(),why);
    assert.ok(!next.evidence.some(e=>e.memory));
  }
  const other=analyze([decide()],{sku:'P2'}).items[0]!;
  assert.ok(!other.evidence.some(e=>e.memory));assert.doesNotMatch(other.issues.join(),/Há decisão/);
  const conflict=analyze([decide()],{},day,[catalog(pen,'40169200')]).items[0]!;
  assert.ok(conflict.ambiguous);assert.deepEqual(conflict.changes,[]);
  const rival=decide({},{id:'22222222-0000-4000-8000-000000000000',codes:{...right,ncm:'40169200'}});
  assert.match(analyze([decide(),rival]).items[0]!.issues.join(),/concorrentes/);
});
test('Alerta conhecido não se repete, mas incoerência e alerta novo voltam para revisão',async()=>{
  const index=await productIndex();
  const run=(alerts:string[],metadata:Record<string,string>)=>{
    const codes={...right,...metadata};
    return siegClassifier({...context,rules:[],index,memory:[decide({metadata},{codes,alerts})]})('NFE',make({metadata:{...wrong,...metadata}}),'100',day,key).items[0]!.issues;
  };
  assert.match(run([],{cfop:'5405'}).join(),/5405/);
  assert.deepEqual(run(['CFOP_ST'],{cfop:'5405'}),[]);
  assert.match(run(['CFOP_TABELA'],{cfop:'5999'}).join(),/não consta/);
});
test('Na compra, o fornecedor faz parte da identidade e não aparece na memória',()=>{
  const row=rowOf({direction:'ENTRADA'});
  const from=(cnpj:string)=>productScope(row,'NFE','SIMPLES','352601'+cnpj+'0'.repeat(24))!;
  const a=from('11111111000191'),b=from('22222222000191');
  assert.notEqual(a.product,b.product);
  assert.ok(!JSON.stringify(a).includes('11111111000191'));
  assert.equal(productScope(row,'NFE','SIMPLES','chave-manual'),undefined);
  assert.equal(productScope(rowOf({sku:''}),'NFE','SIMPLES',key),undefined);
  assert.notEqual(conditionKey(a.conditions,{ncm:'1'}),conditionKey(a.conditions,{ncm:'2'}));
  assert.deepEqual(recall([],row,'NFE','SIMPLES',day,key),{});
});
test('Correção manual que cria incoerência exige justificativa',async()=>{
  const index=await productIndex(),classify=siegClassifier({...context,index,rules:[catalog('Caneta esferográfica azul','96081000')]});
  const source=make({description:'CANETA ESFEROGRAFICA AZUL'}),edited=make({description:'CANETA ESFEROGRAFICA AZUL',metadata:{cfop:'5999'}});
  const first=classify('NFE',source,'100',day,key),final=classify('NFE',edited,'100',day,key);
  assert.deepEqual(first.items[0]!.issues,[]);
  assert.throws(()=>confirmSieg(first,'NFE',edited,'100',{key:first.key,reasons:{}},final),/5999/);
  assert.equal(confirmSieg(first,'NFE',edited,'100',{key:first.key,reasons:{1:'Conferido'}},final).length,1);
});
