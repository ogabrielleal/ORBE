import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { reconcileExact } from '../src/engines/accounting/accounting.engine.js';
import { calculatePayroll, type PayrollRulePack } from '../src/engines/payroll/payroll.engine.js';
import { calculateDifference } from '../src/engines/payroll/difference.js';
import { validateFiscalDocumentBatch } from '../src/engines/department-operations.js';
import { insertFiscalDocuments } from '../src/engines/fiscal/insert-documents.js';
import { isIsoDate, parseCents } from '../src/expansion/validation.js';
import { isUniqueViolation } from '../src/portfolio/database-errors.js';

test('reconciliação separa empates, respeita a tolerância inclusiva e usa cada lançamento uma vez', () => {
  const row = (id:string, date:string, reference?:string) => ({id, date, amountCents:'-1050', reference});
  const ledger = [row('later','2026-01-02'),row('earlier','2025-12-31',''),
    row('named','2026-01-01','A'), row('other','2026-01-01','a')];
  const bank = [row('review','2026-01-01'),row('first','2025-12-30'),row('second','2026-01-01'),
    row('third','2026-01-01','A'),row('repeat','2026-01-01','A')];
  const result = reconcileExact({bank,ledger,dateToleranceDays:1});
  // Identical movements that dispute one entry stay for review. Their position in the statement decides nothing.
  assert.deepEqual(result.ambiguous,[['review','later'],['second','later'],['third','named'],['repeat','named']]
    .map(([bankId,id])=>({bankId,candidateLedgerIds:[id],reason:'MULTIPLE_BANK_MOVEMENTS'})));
  assert.deepEqual(result.matches.map(r=>[r.bankId,r.ledgerId,r.matchType]),[['first','earlier','AMOUNT_DATE']]);
  assert.deepEqual(result.unmatchedBank,[]);
  assert.deepEqual(result.unmatchedLedger,['later','named','other']);
  assert.equal(result.autoPostingAllowed,false);
  assert.throws(()=>reconcileExact({bank:[],ledger:[row('bad','2026-02-30')]}),/Invalid date/);
});

test('índice de conciliação equivale à varredura para valores repetidos e referências opcionais', () => {
  const rows = (prefix:string, step:number) => Array.from({length:130},(_,i)=>({
    id:prefix+i, amountCents:String(i*step%9-4), reference:[undefined,'','A','B'][i*step%4],
    date:'2026-03-'+String(1+(i*step%25)).padStart(2,'0')
  }));
  const ledger=rows('l',7),bank=rows('b',11).reverse();
  for(const dateToleranceDays of [0,1,7,90]) {
    const used=new Set<string>(), expected=new Map<string,string[]>();
    const gap=(b:typeof bank[number],l:typeof ledger[number])=>Math.abs(Date.parse(b.date)-Date.parse(l.date))/86400000;
    const options=(b:typeof bank[number])=>ledger.filter(l=>!used.has(l.id) && (b.reference||'')===(l.reference||'')
      && l.amountCents===b.amountCents && gap(b,l)<=dateToleranceDays);
    // Plain scan of the same rule: in each round, the closest movement takes its only candidate.
    for(let changed=true;changed;){
      const single=bank.filter(b=>!expected.has(b.id)).map(b=>({b,list:options(b)})).filter(r=>r.list.length===1).map(r=>({b:r.b,l:r.list[0]!}));
      const won=single.filter(r=>single.every(o=>o===r||o.l!==r.l||gap(o.b,o.l)>gap(r.b,r.l)));
      for(const {b,l} of won){expected.set(b.id,[l.id]);used.add(l.id);}
      changed=won.length>0;
    }
    for(const b of bank)if(!expected.has(b.id))expected.set(b.id,options(b).map(l=>l.id));
    const result=reconcileExact({ledger,bank,dateToleranceDays});
    const pairs=(list:typeof bank)=>reconcileExact({ledger,bank:list,dateToleranceDays}).matches.map(m=>m.bankId+'-'+m.ledgerId).sort();
    assert.deepEqual(pairs([...bank].reverse()),pairs(bank));
    const actual=new Map<string,string[]>();
    for(const row of result.matches) actual.set(row.bankId!,[row.ledgerId!]);
    for(const row of result.ambiguous) actual.set(String(row.bankId),row.candidateLedgerIds as string[]);
    for(const id of result.unmatchedBank) actual.set(id,[]);
    assert.deepEqual(actual,expected);
    assert.deepEqual(result.unmatchedLedger,ledger.filter(x=>!used.has(x.id)).map(x=>x.id));
  }
});

test('folha complementar usa a pessoa correta e bloqueia originais incompletos ou duplicados',()=>{
  const pack:PayrollRulePack={schemaVersion:1,currency:'BRL',baseSalaryIncidences:{},rubrics:[],
    socialSecurity:{bands:[{upToCents:null,rateBps:0}]},incomeTax:{bands:[{upToCents:null,rateBps:0}]},fgtsRateBps:0};
  const competence='2026-01';
  const employees=['one','two','three'].map((employeeId,i)=>({employeeId,monthlySalaryCents:100000+i*10000,events:[]}));
  const original=calculatePayroll({competence,employees},pack);
  const changes=['three','one'].map(employeeId=>({employeeId,correctedSalaryCents:130000,events:[]}));
  const result=calculateDifference(competence,original,employees,changes,pack);
  assert.deepEqual(result.employees.map(r=>[r.employeeId,r.netPayCents]),[['three','10000'],['one','30000']]);
  assert.equal(result.totalNetCents,'40000');
  assert.throws(()=>calculateDifference(competence,original,employees.slice(1),changes,pack),/ausente/);
  assert.throws(()=>calculateDifference(competence,original,employees.concat(employees),changes,pack),/duplicado/);
  assert.throws(()=>calculateDifference(competence,{...original,employees:[]},employees,changes,pack),/ausente/);
});

test('lote fiscal de 5 mil documentos envia 20 blocos parametrizados e interrompe em falha',async()=>{
  const docs=validateFiscalDocumentBatch('2026-01',Array.from({length:5000},(_,i)=>({
    documentType:'NFE',issuedAt:'2026-01-02',competence:'2026-01',sourceDocumentId:'doc-'+i,
    contentHash:i.toString(16).padStart(64,'0'),documentKey:'key-test-'+i,grossAmountCents:'9007199254740993'
  })));
  let count=0;
  const db={async query(sql:string,args:unknown[]){
    assert.deepEqual(args.slice(0,4),['tenant','batch','company','actor']);
    assert.ok(!sql.includes('key-test-'));
    const rows=JSON.parse(String(args[4]));
    assert.deepEqual(rows,docs.slice(count*250,++count*250));
    return {rowCount:rows.length};
  }};
  await insertFiscalDocuments(db,'tenant','batch','company','actor',docs);
  assert.equal(count,20);
  let calls=0;
  await assert.rejects(insertFiscalDocuments({async query(){return {rowCount:++calls===1?250:0};}},
    'tenant','batch','company','actor',docs.slice(0,501)),/incompleta/);
  assert.equal(calls,2);
});

test('validações compartilhadas distinguem centavos, datas reais e conflito de chave',()=>{
  assert.equal(parseCents(' -20 '),-20n);
  assert.throws(()=>parseCents(Number.MAX_SAFE_INTEGER+1),BadRequestException);
  assert.equal(parseCents('9007199254740993'),9007199254740993n);
  assert.throws(()=>parseCents('10.25'),BadRequestException);
  assert.equal(isIsoDate('2024-02-29'),true);
  assert.equal(isIsoDate('2025-02-29'),false);
  assert.equal(isUniqueViolation({code:'23505'}),true);
  assert.equal(isUniqueViolation({code:'23503'}),false);
  assert.equal(isUniqueViolation(null),false);
});
