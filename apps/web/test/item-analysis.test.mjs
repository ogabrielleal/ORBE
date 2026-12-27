import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeItem,suggestOperation} from '../lib/item-analysis.ts';
import {departmentRequest,newFiscalDocument,newTaxItem} from '../lib/department-actions.ts';

const cnpj='00000000000100';
const doc={issuer:cnpj,recipient:'11111111111111',date:'2026-01-10',type:'NFSE',eligible:true,explicit:true,balanced:true,status:'validated'};
const item={operation:'SERVICO_PRESTADO',description:'Assessoria de software',serviceCode:'01',city:'1234567',iss:'200',retained:'100',cfop:''};
test('IA local não substitui identificação, regras e tratamento de cancelamentos',()=>{
  assert.equal(suggestOperation('Consultoria & serviços técnicos').label,'Serviço');
  assert.equal(suggestOperation('revenda de mercadoria').label,'Mercadoria');
  assert.equal(suggestOperation('devolução parcial').label,'Devolução');
  assert.equal(suggestOperation('outros').label,'Inconclusivo');
  assert.equal(analyzeItem(doc,item,cnpj,'SIMPLES','1234567').valid,true);
  assert.equal(analyzeItem({...doc,cancelled:true},item,cnpj,'SIMPLES').valid,false);
  assert.equal(analyzeItem({...doc,balanced:false},item,cnpj,'SIMPLES').valid,false);
  assert.equal(analyzeItem(doc,item,'99999999999999','SIMPLES').valid,false);
  assert.equal(analyzeItem(doc,item,doc.recipient,'SIMPLES').direction,'Entrada');
  assert.equal(analyzeItem(doc,item,cnpj,'SIMPLES').references[0].url.endsWith('/lcp116.htm'),true);
  assert.ok(analyzeItem(doc,{...item,retained:'201'},cnpj,'SIMPLES').reasons.some(m=>m.includes('maior')));
});
test('cadastro fiscal envia itens e não preenche base ausente com zero',()=>{
  const record=newFiscalDocument();
  const send=()=>departmentRequest('fiscalBatch','','',{documents:[record]});
  assert.throws(send,/natureza/);
  record.normalizedPayload.items[0].metadata.operation='COMPRA';
  record.normalizedPayload.items[0].grossCents='50';
  assert.throws(send,/soma/);
  const other=newTaxItem();
  other.metadata.operation='COMPRA';other.grossCents='60';other.icmsCents='0';
  record.normalizedPayload.items.push(other);
  record.grossAmountCents='110';
  const sent=send().body.documents[0];
  assert.equal(sent.normalizedPayload.items[1].icmsCents,'0');
  assert.equal(sent.normalizedPayload.items[0].taxableBaseCents,undefined);
  assert.equal(sent.recipientCnpj,undefined);
});
