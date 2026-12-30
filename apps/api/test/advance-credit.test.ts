import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPayment } from '../src/engines/fiscal/advance-credit.js';

const advance={establishmentId:'e',competence:'2027-01',status:'approved',version:'v',dueCents:'13500',paid:false};
const today='2027-02-26',body={paidOn:'2027-02-25',paidCents:'13500'};

test('the paid partial anticipation is a credit of the month of the payment',()=>{
  assert.deepEqual(checkPayment(advance,body,today),{...body,month:'2027-02'});
  assert.equal(checkPayment({...advance,status:'transmitted'},{...body,paidCents:'5000'},today).paidCents,'5000');
});

test('refuses payments that cannot give a credit',()=>{
  const refuse=(pattern:RegExp,change:Partial<typeof advance>,input:unknown=body)=>assert.throws(()=>checkPayment({...advance,...change},input,today),pattern);
  refuse(/Aprove a apuração/,{status:'requires_review'});
  refuse(/Aprove a apuração/,{status:'cancelled'});
  refuse(/não tem antecipação parcial/,{dueCents:'0'});
  refuse(/já foi registrado/,{paid:true});
  refuse(/ainda não chegou/,{}, {...body,paidOn:'2027-02-27'});
  refuse(/anterior ao mês/,{}, {...body,paidOn:'2026-12-31'});
  refuse(/passa da antecipação/,{}, {...body,paidCents:'13501'});
  for(const bad of [null,{},{...body,paidOn:'2027-02-30'},{...body,paidCents:'0'},{...body,paidCents:'10,00'},{...body,extra:1}])refuse(/Informe a data/,{},bad);
});
