import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { calculateFiscal } from './fiscal/fiscal.engine.js';
import {buildFinancialStatement, calculateTrialBalance, reconcileExact, validateJournalEntry} from './accounting/accounting.engine.js';

const form=z.object({competence:z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
  first:z.string().regex(/^[1-9]\d{0,12}$/),second:z.string().regex(/^\d{1,13}$/)});
export function taxExample(body:unknown){
  const parsed=form.extend({rate:z.number().int().min(0).max(10000)}).strict().safeParse(body);
  if(!parsed.success)throw new BadRequestException('Informe a base, o crédito e uma alíquota de 0 a 100%.');
  const {competence,first,second,rate}=parsed.data;
  const result=calculateFiscal({competence,regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},
    items:[{lineId:'1',amountCents:first,ruleCode:'D'},{lineId:'2',amountCents:second,ruleCode:'C'}]},
    {currency:'BRL',schemaVersion:1,rules:[
      {method:'PERCENTAGE',rateBps:rate,code:'D',taxCode:'EXEMPLO'},
      {method:'CREDIT',rateBps:10000,code:'C',taxCode:'EXEMPLO'}]});
  return {amounts:{'Débito':result.totalTaxCents,'Crédito':result.totalCreditsCents,'Saldo líquido':result.netTaxCents}};
}
export function journalExample(body:unknown){
  const parsed=form.extend({kind:z.enum(['accountingJournal','accountingReconcile','accountingBalance','BALANCE_SHEET','CASH_FLOW','INCOME_STATEMENT'])}).strict().safeParse(body);
  if(!parsed.success)throw new BadRequestException('Confira os dois valores em reais.');
  const {competence,kind,first,second}=parsed.data, date=competence+'-01';
  if(kind==='accountingReconcile'){
    const r=reconcileExact({bank:[{date,id:'b',amountCents:first}],ledger:[{date,id:'l',amountCents:second}]});
    return {message:r.matches.length?'Movimentos conciliados.':'Valores divergentes. Confira o extrato e o razão.'};
  }
  if(kind==='accountingJournal'||kind==='accountingBalance'){
    const lines=[{accountCode:'1',debitCents:first,creditCents:'0',normalSide:'DEBIT' as const},
      {accountCode:'2',debitCents:'0',creditCents:second,normalSide:'CREDIT' as const}];
    if(kind==='accountingJournal'){
      try{validateJournalEntry({entryDate:date,description:'Simulação',lines});}
      catch{throw new BadRequestException('O lançamento exige débito e crédito positivos de mesmo valor.');}
    }
    const r=calculateTrialBalance(lines);
    return {amounts:{'Débito':r.totalDebitsCents,'Crédito':r.totalCreditsCents,'Diferença':String(BigInt(first)-BigInt(second))}};
  }
  const [positive,negative]=kind==='INCOME_STATEMENT'?['Receitas','Despesas']:kind==='CASH_FLOW'?['Entradas','Saídas']:['Ativo','Passivo e PL'];
  const r=buildFinancialStatement({statementType:kind,competence,balances:[{accountCode:'1',balanceCents:first},{accountCode:'2',balanceCents:second}],
    mapping:[{lineCode:'1',label:positive!,lineType:'DETAIL',accountCodes:['1']},{lineCode:'2',label:negative!,lineType:'DETAIL',accountCodes:['2'],sign:-1}]});
  return {amounts:{[positive!]:first,[negative!]:second,[kind==='BALANCE_SHEET'?'Diferença':'Resultado']:r.totalCents}};
}
