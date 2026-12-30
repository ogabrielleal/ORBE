import test from 'node:test';
import assert from 'node:assert/strict';
import {taxBalances,type Balance,type Movement} from '../src/engines/fiscal/tax-balance.js';

const move=(competence:string,code:string,debits:number,credits:number):Movement=>({competence,code,debits:String(debits),credits:String(credits)});
const of=(rows:Balance[],code:string)=>{const b=rows.find(r=>r.code===code);return b&&[b.opening,b.due,b.closing].map(Number);};

test('saldo credor passa para o mês seguinte até acabar',()=>{
  const list=[move('2027-01','ICMS',100,400),move('2027-02','ICMS',250,50),move('2027-03','ICMS',500,100)];
  assert.deepEqual(of(taxBalances('2027-01',list),'ICMS'),[0,0,300]);
  assert.deepEqual(of(taxBalances('2027-02',list),'ICMS'),[300,0,100]);
  assert.deepEqual(of(taxBalances('2027-03',list),'ICMS'),[100,300,0]);
  // A month without movement keeps the balance.
  assert.deepEqual(of(taxBalances('2027-05',list.slice(0,1)),'ICMS'),[300,0,300]);
  assert.deepEqual(taxBalances('2027-05',list),[]);
});
test('cada tributo tem o seu saldo, e vários lotes do mês se somam',()=>{
  const list=[move('2027-01','ICMS',0,300),move('2027-01','IPI',200,0),move('2027-02','IPI',100,0),move('2027-02','ICMS',100,0),move('2027-02','ICMS',50,20)];
  const rows=taxBalances('2027-02',list);
  assert.deepEqual(of(rows,'IPI'),[0,100,0]);
  assert.deepEqual(of(rows,'ICMS'),[300,0,170]);
});
test('IBS e CBS só formam saldo a partir de março de 2027',()=>{
  const list=[move('2026-11','CBS',10,900),move('2027-03','CBS',100,150),move('2027-04','CBS',80,0)];
  assert.deepEqual(taxBalances('2026-12',list),[]);
  assert.deepEqual(of(taxBalances('2027-03',list),'CBS'),[0,0,50]);
  assert.deepEqual(of(taxBalances('2027-04',list),'CBS'),[50,30,0]);
});
test('saldo informado na entrada da empresa substitui o histórico anterior',()=>{
  const list=[move('2027-01','ICMS',0,999),move('2027-02','ICMS',100,0)],settings={openingCreditMonth:'2027-02',openingCreditICMSCents:'70'};
  assert.deepEqual(of(taxBalances('2027-02',list,settings),'ICMS'),[70,30,0]);
  assert.deepEqual(of(taxBalances('2027-01',list,settings),'ICMS'),[0,0,999]);
});
test('mês anterior aberto deixa o saldo provisório',()=>{
  const list=[move('2027-01','ICMS',0,300),move('2027-02','ICMS',100,0)];
  assert.deepEqual(taxBalances('2027-02',list)[0]!.waiting,['2027-01']);
  assert.deepEqual(taxBalances('2027-02',list,{},new Map([['2027-01',null]]))[0]!.waiting,[]);
  // Without a balance to carry there is nothing to wait for.
  assert.deepEqual(taxBalances('2027-02',[move('2027-01','ICMS',300,0),list[1]!])[0]!.waiting,[]);
});
test('mês fechado não muda, e a diferença posterior vai para o próximo',()=>{
  const february=taxBalances('2027-02',[move('2027-01','ICMS',0,300),move('2027-02','ICMS',100,0)]);
  const closed=new Map([['2027-02',february]]);
  const late=[move('2027-01','ICMS',0,350),move('2027-02','ICMS',100,0),move('2027-03','ICMS',400,0)];
  assert.deepEqual(taxBalances('2027-02',late,{},closed),february);
  assert.deepEqual(of(taxBalances('2027-03',late,{},closed),'ICMS'),[250,150,0]);
});
