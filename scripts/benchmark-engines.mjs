// Run after building @orbe/api. Pure synthetic inputs. No database or external connections.
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {reconcileExact} from '../apps/api/dist/engines/accounting/accounting.engine.js';
import {calculateDifference} from '../apps/api/dist/engines/payroll/difference.js';
import {calculatePayroll} from '../apps/api/dist/engines/payroll/payroll.engine.js';

function measure(name,n,fn,check){
  check(fn());
  const samples=[];
  for(let run=0;run<5;run++){
    const start=performance.now();
    const output=fn();
    samples.push(performance.now()-start);
    check(output);
  }
  samples.sort((a,b)=>a-b);
  console.log(JSON.stringify({name,n,medianMs:+samples[2].toFixed(2),minMs:+samples[0].toFixed(2),maxMs:+samples[4].toFixed(2)}));
}
console.log(process.version,process.platform,process.arch);
for(const n of [500,2000]){
  const ledger=Array.from({length:n},(_,i)=>({id:'l'+i,date:'2026-10-01',amountCents:String(1000+i)}));
  const bank=ledger.map((x,i)=>({...x,id:'b'+i})).reverse();
  measure('reconciliation',n,()=>reconcileExact({ledger,bank}),result=>{
    assert.equal(result.matches.length,n);
    assert.equal(result.status,'RECONCILED');
    result.matches.forEach((m,i)=>assert.equal(m.ledgerId,'l'+(n-1-i)));
  });
}
const competence='2026-10';
const pack={schemaVersion:1,currency:'BRL',baseSalaryIncidences:{socialSecurity:true,incomeTax:true,fgts:true},rubrics:[],
  socialSecurity:{bands:[{upToCents:null,rateBps:1000}]},incomeTax:{bands:[{upToCents:null,rateBps:1000}]},fgtsRateBps:800};
for(const n of [1000,5000]){
  const employees=Array.from({length:n},(_,i)=>({employeeId:'qa-'+i,monthlySalaryCents:'300000',events:[]}));
  const original=calculatePayroll({competence,employees},pack);
  const corrections=employees.map(({employeeId})=>({employeeId,correctedSalaryCents:'301000',events:[]})).reverse();
  measure('payrollDifference',n,()=>calculateDifference(competence,original,employees,corrections,pack),result=>{
    assert.equal(result.totalGrossCents,String(n*1000));
    assert.equal(result.employees.length,n);
    result.employees.forEach((row,i)=>assert.equal(row.employeeId,corrections[i].employeeId));
  });
}
