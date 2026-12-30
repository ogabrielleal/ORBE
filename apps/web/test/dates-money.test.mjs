import assert from 'node:assert/strict';
import test from 'node:test';
import {brDate,thisMonth,today} from '../lib/dates.ts';
import {currency,moneyCents} from '../lib/money.ts';

test('hoje é o dia do computador, mesmo depois das 21h',()=>{
  const night=new Date(2026,11,31,22,30);
  assert.equal(today(night),'2026-12-31');
  assert.equal(thisMonth(night),'2026-12');
});
test('data brasileira aceita data com hora',()=>{
  assert.equal(brDate('2027-03-01'),'01/03/2027');
  assert.equal(brDate('2027-03-01T10:00:00Z'),'01/03/2027');
});
test('valor digitado vira centavos sem arredondar',()=>{
  assert.equal(moneyCents('1234,5'),'123450');
  assert.equal(moneyCents('0.07'),'7');
  assert.equal(moneyCents('90071992547409.93'),'9007199254740993');
  assert.equal(moneyCents('1.234,56'),'0');
});
test('saldo negativo só é aceito onde faz sentido',()=>{
  assert.equal(moneyCents('-150,00',true),'-15000');
  assert.equal(moneyCents('-150,00'),'0');
});
test('moeda',()=>assert.equal(currency(123456).replace(/\s/g,' '),'R$ 1.234,56'));
