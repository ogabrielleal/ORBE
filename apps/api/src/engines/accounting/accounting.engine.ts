import { asCents, divRound, isRealIsoDate, roundRatio, sumCents, toBigIntCents, type Cents } from '../money.js';

export interface JournalLineInput { accountCode:string; description?:string; debitCents:Cents; creditCents:Cents; documentReference?:string }
export function validateJournalEntry(input:{entryDate:string;description:string;lines:JournalLineInput[]}) {
  if(!isRealIsoDate(input.entryDate)) throw new Error('entryDate must use YYYY-MM-DD.');
  if(!input.description?.trim() || input.lines.length<2) throw new Error('A journal entry requires a description and at least two lines.');
  const lines=input.lines.map((line,index)=>{
    const debit=toBigIntCents(line.debitCents,`lines[${index}].debitCents`),credit=toBigIntCents(line.creditCents,`lines[${index}].creditCents`);
    if(debit<0n||credit<0n||(debit>0n&&credit>0n)||(debit===0n&&credit===0n)) throw new Error(`Journal line ${index+1} must have exactly one positive debit or credit.`);
    if(!line.accountCode?.trim()) throw new Error(`Journal line ${index+1} requires accountCode.`);
    return {...line,debitCents:asCents(debit),creditCents:asCents(credit)};
  });
  const debit=sumCents(lines.map(x=>BigInt(x.debitCents))),credit=sumCents(lines.map(x=>BigInt(x.creditCents)));
  if(debit!==credit) throw new Error(`Unbalanced journal entry: debits ${debit} cents; credits ${credit} cents.`);
  return {engineCode:'ORBE-ACCOUNTING-1',entryDate:input.entryDate,description:input.description,lines,totalDebitsCents:asCents(debit),totalCreditsCents:asCents(credit),differenceCents:'0',status:'VALIDATED' as const,postingAllowed:false,postingRequiresSeparateApproval:true};
}

export interface TrialBalanceLine { accountCode:string; normalSide:'DEBIT'|'CREDIT'; debitCents:Cents; creditCents:Cents }
export function calculateTrialBalance(lines:TrialBalanceLine[]) {
  const map=new Map<string,{debit:bigint;credit:bigint;normalSide:'DEBIT'|'CREDIT'}>();
  for(const line of lines){const debit=toBigIntCents(line.debitCents),credit=toBigIntCents(line.creditCents);if(debit<0n||credit<0n)throw new Error('Trial balance values cannot be negative.');const current=map.get(line.accountCode)??{debit:0n,credit:0n,normalSide:line.normalSide};if(current.normalSide!==line.normalSide)throw new Error(`Conflicting normal side for account ${line.accountCode}.`);current.debit+=debit;current.credit+=credit;map.set(line.accountCode,current);}
  const accounts=[...map.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([accountCode,v])=>({accountCode,normalSide:v.normalSide,debitCents:asCents(v.debit),creditCents:asCents(v.credit),balanceCents:asCents(v.normalSide==='DEBIT'?v.debit-v.credit:v.credit-v.debit)}));
  const debits=sumCents(accounts.map(x=>BigInt(x.debitCents))),credits=sumCents(accounts.map(x=>BigInt(x.creditCents)));
  return {engineCode:'ORBE-ACCOUNTING-1',accounts,totalDebitsCents:asCents(debits),totalCreditsCents:asCents(credits),balanced:debits===credits,status:debits===credits?'BALANCED' as const:'UNBALANCED' as const};
}

export function calculateStraightLineDepreciation(input:{costCents:Cents;residualCents:Cents;usefulLifeMonths:number;monthsInService:number;priorAccumulatedCents:Cents}) {
  const cost=toBigIntCents(input.costCents),residual=toBigIntCents(input.residualCents),prior=toBigIntCents(input.priorAccumulatedCents);
  if(cost<0n||residual<0n||prior<0n||residual>cost||prior>cost-residual)throw new Error('Invalid asset cost, residual value or accumulated depreciation.');
  if(!Number.isSafeInteger(input.usefulLifeMonths)||input.usefulLifeMonths<1||!Number.isSafeInteger(input.monthsInService)||input.monthsInService<1)throw new Error('Useful life and months in service must be positive integers.');
  const depreciable=cost-residual,monthly=divRound(depreciable,input.usefulLifeMonths),remaining=depreciable-prior;
  const cumulativeReference=roundRatio(depreciable*BigInt(input.monthsInService),BigInt(input.usefulLifeMonths));
  // monthsInService is cumulative since acquisition. Subtract depreciation already
  // accumulated; otherwise every monthly run would reapply the full cumulative amount.
  const cumulativeTarget=cumulativeReference>depreciable?depreciable:cumulativeReference;
  const periodAmount=cumulativeTarget>prior?cumulativeTarget-prior:0n;
  const current=remaining<=0n?0n:(periodAmount<remaining?periodAmount:remaining);
  return {engineCode:'ORBE-ACCOUNTING-1',method:'STRAIGHT_LINE',depreciableBaseCents:asCents(depreciable),monthlyReferenceCents:asCents(monthly),monthsInService:input.monthsInService,currentDepreciationCents:asCents(current),accumulatedAfterCents:asCents(prior+current),netBookValueCents:asCents(cost-prior-current),status:'CALCULATED' as const,requiresReview:true};
}

export function reconcileExact(input:{bank:Array<{id:string;amountCents:Cents;date:string;reference?:string}>;ledger:Array<{id:string;amountCents:Cents;date:string;reference?:string}>;dateToleranceDays?:number}) {
  const tolerance=input.dateToleranceDays??0;if(!Number.isSafeInteger(tolerance)||tolerance<0||tolerance>90)throw new Error('dateToleranceDays must be between 0 and 90.');
  const bankIds=new Set(input.bank.map(x=>x.id)),ledgerIds=new Set(input.ledger.map(x=>x.id));if(bankIds.size!==input.bank.length||ledgerIds.size!==input.ledger.length)throw new Error('Bank and ledger input IDs must be unique.');const used=new Set<string>();const matches:Array<Record<string,string>>=[];const ambiguous:Array<Record<string,unknown>>=[];const unmatchedBank:Array<string>=[];
  const day=(date:string)=>{if(!isRealIsoDate(date))throw new Error(`Invalid date ${date}.`);const value=Date.parse(`${date}T00:00:00Z`);return Math.floor(value/86400000);};
  type Candidate = {id:string; order:number; dateDay:number};
  const ledgerIndex = new Map<string, Map<number, Candidate[]>>();
  function key(row:typeof input.ledger[number], amount:bigint) {
    if (row.reference != null && typeof row.reference !== 'string') throw new Error('Invalid reference.');
    return amount.toString() + '|' + (row.reference ?? '');
  }
  input.ledger.forEach((row, order) => {
    const group = key(row, toBigIntCents(row.amountCents));
    const dateDay = day(row.date);
    let days = ledgerIndex.get(group);
    if (!days) ledgerIndex.set(group, days = new Map());
    const entries = days.get(dateDay) ?? [];
    entries.push({id:row.id, order, dateDay});
    days.set(dateDay, entries);
  });
  for (const bank of input.bank) {
    const amount = toBigIntCents(bank.amountCents);
    const bankDay = day(bank.date);
    const days = ledgerIndex.get(key(bank, amount));
    const candidates: Candidate[] = [];
    if (days) {
      for (let d = bankDay - tolerance; d <= bankDay + tolerance; d++) {
        const entries = days.get(d);
        if (entries) for (const entry of entries) candidates.push(entry);
      }
    }
    if (candidates.length === 1) {
      const candidate = candidates[0]!;
      // Only a singleton can be consumed. Ambiguous groups remain available for review.
      days!.delete(candidate.dateDay);
      used.add(candidate.id);
      matches.push({bankId:bank.id, ledgerId:candidate.id, amountCents:asCents(amount),
        matchType:bank.reference ? 'REFERENCE_AMOUNT_DATE' : 'AMOUNT_DATE'});
    } else if (candidates.length > 1) {
      if (tolerance) candidates.sort((a,b) => a.order - b.order);
      ambiguous.push({bankId:bank.id, candidateLedgerIds:candidates.map(x=>x.id), reason:'MULTIPLE_EXACT_CANDIDATES'});
    } else unmatchedBank.push(bank.id);
  }
  const unmatchedLedger=input.ledger.filter(x=>!used.has(x.id)).map(x=>x.id);
  return {engineCode:'ORBE-ACCOUNTING-1',matches,ambiguous,unmatchedBank,unmatchedLedger,status:ambiguous.length||unmatchedBank.length||unmatchedLedger.length?'REQUIRES_REVIEW' as const:'RECONCILED' as const,autoPostingAllowed:false};
}

export interface StatementMappingLine {lineCode:string;label:string;lineType:'DETAIL'|'SUBTOTAL';accountCodes?:string[];childLineCodes?:string[];sign?:1|-1}
export function buildFinancialStatement(input:{statementType:'BALANCE_SHEET'|'INCOME_STATEMENT'|'CASH_FLOW';competence:string;balances:Array<{accountCode:string;balanceCents:Cents}>;mapping:StatementMappingLine[]}){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.competence))throw new Error('Statement competence must use YYYY-MM.');
  if(!Array.isArray(input.mapping)||!input.mapping.length)throw new Error('Informe as linhas da demonstração.');
  const accounts=new Set<string>();
  const details=new Map<string,Set<string>>();
  for(const line of input.mapping){
    if(line.lineType==='DETAIL'){
      for(const code of line.accountCodes??[]){
        if(typeof code!=='string'||!code.trim()||accounts.has(code))throw new Error('Conta vazia ou repetida na demonstração: '+code);
        accounts.add(code);
      }
      details.set(line.lineCode,new Set([line.lineCode]));
    }else if(line.lineType==='SUBTOTAL'){
      const nested=new Set<string>();
      for(const code of line.childLineCodes??[]){
        for(const child of details.get(code)??[]){
          if(nested.has(child))throw new Error('Subtotal com dupla contagem: '+line.lineCode+' / '+child);
          nested.add(child);
        }
      }
      details.set(line.lineCode,nested);
    }else throw new Error('Tipo de linha inválido na demonstração.');
  }
  const codes=new Set<string>();for(const line of input.mapping){if(!line.lineCode||!line.label||codes.has(line.lineCode))throw new Error('Statement mapping requires unique line codes and labels.');codes.add(line.lineCode);if(line.lineType==='DETAIL'&&(!Array.isArray(line.accountCodes)||!line.accountCodes.length))throw new Error(`Detail line ${line.lineCode} requires accountCodes.`);if(line.lineType==='SUBTOTAL'&&(!Array.isArray(line.childLineCodes)||!line.childLineCodes.length))throw new Error(`Subtotal ${line.lineCode} requires childLineCodes.`);if(line.sign!==undefined&&line.sign!==1&&line.sign!==-1)throw new Error(`Invalid sign on statement line ${line.lineCode}.`);}
  const balances=new Map(input.balances.map(x=>[x.accountCode,toBigIntCents(x.balanceCents)]));const computed=new Map<string,bigint>();const rows:Array<{lineCode:string;label:string;lineType:'DETAIL'|'SUBTOTAL';amountCents:string}> = [];
  for(const line of input.mapping){let amount:bigint;if(line.lineType==='DETAIL'){amount=sumCents((line.accountCodes??[]).map(code=>balances.get(code)??0n));}else{for(const child of line.childLineCodes??[]){if(!computed.has(child))throw new Error(`Subtotal ${line.lineCode} references an unknown or later line ${child}.`);}amount=sumCents((line.childLineCodes??[]).map(code=>computed.get(code)!));}if(line.sign===-1)amount=-amount;computed.set(line.lineCode,amount);rows.push({lineCode:line.lineCode,label:line.label,lineType:line.lineType,amountCents:asCents(amount)});}
  return {engineCode:'ORBE-ACCOUNTING-1',statementType:input.statementType,competence:input.competence,currency:'BRL',rows,totalCents:asCents(sumCents(rows.filter(x=>x.lineType==='DETAIL').map(x=>BigInt(x.amountCents)))),status:'CALCULATED' as const,requiresTechnicalReview:true};
}
