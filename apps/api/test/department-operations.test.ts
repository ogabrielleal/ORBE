import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDepreciationJournalLines, buildFiscalJournalLines, buildPayrollJournalLines, validateCorporateTransition, validateFiscalDocumentBatch, validateTimeEntry } from '../src/engines/department-operations.js';

test('fiscal document batch rejects duplicate keys, mismatched competence and malformed hashes', () => {
  const base = { sourceDocumentId: 'doc-1', documentType: 'NFE' as const, documentKey: 'NFE-00000001', issuedAt: '2026-12-01', competence: '2026-12', grossAmountCents: '10000', contentHash: 'a'.repeat(64) };
  assert.equal(validateFiscalDocumentBatch('2026-12', [base]).length, 1);
  assert.throws(() => validateFiscalDocumentBatch('2026-12', [base, { ...base, sourceDocumentId: 'doc-2' }]), /Duplicate documentKey/);
  assert.throws(() => validateFiscalDocumentBatch('2026-12', [{ ...base, competence: '2026-11' }]), /does not match/);
  assert.throws(() => validateFiscalDocumentBatch('2026-12', [{ ...base, contentHash: 'bad' }]), /SHA-256/);
});

test('corporate transitions require protocol before protocolled state', () => {
  assert.throws(() => validateCorporateTransition('ready_review', 'protocolled'), /protocol number/);
  assert.equal(validateCorporateTransition('ready_review', 'protocolled', 'JUCEB-123'), true);
  assert.throws(() => validateCorporateTransition('closed', 'under_analysis'), /Invalid corporate case transition/);
});

test('fiscal source posting creates balanced expense and payable lines', () => {
  const lines = buildFiscalJournalLines({ amountCents: '15000', debitAccountCode: '4.1.1', creditAccountCode: '2.1.1' });
  assert.equal(lines.reduce((s, x) => s + BigInt(x.debitCents), 0n).toString(), '15000');
  assert.equal(lines.reduce((s, x) => s + BigInt(x.creditCents), 0n).toString(), '15000');
});


test('depreciation source posting balances expense and accumulated depreciation', () => {
  const lines = buildDepreciationJournalLines({ amountCents: '25000', expenseAccountCode: '5.1.3', accumulatedDepreciationAccountCode: '1.2.9' });
  assert.equal(lines.reduce((s, x) => s + BigInt(x.debitCents), 0n).toString(), '25000');
  assert.equal(lines.reduce((s, x) => s + BigInt(x.creditCents), 0n).toString(), '25000');
});

test('payroll source posting reconciles gross, deductions, net and employer charges', () => {
  const lines = buildPayrollJournalLines({ grossCents: '100000', deductionsCents: '20000', netCents: '80000', employerChargesCents: '8000', salaryExpenseAccount: '5.1.1', employerChargeExpenseAccount: '5.1.2', netPayableAccount: '2.1.1', deductionsPayableAccount: '2.1.2', employerChargesPayableAccount: '2.1.3' });
  const debits = lines.reduce((s, x) => s + BigInt(x.debitCents), 0n);
  const credits = lines.reduce((s, x) => s + BigInt(x.creditCents), 0n);
  assert.equal(debits.toString(), '108000'); assert.equal(credits.toString(), '108000');
  assert.throws(() => buildPayrollJournalLines({ grossCents: '100000', deductionsCents: '20000', netCents: '70000', employerChargesCents: '8000', salaryExpenseAccount: '5.1.1', employerChargeExpenseAccount: '5.1.2', netPayableAccount: '2.1.1', deductionsPayableAccount: '2.1.2', employerChargesPayableAccount: '2.1.3' }), /do not reconcile/);
});

test('time entry uses a real date and fixed-point quantities', () => {
  assert.equal(validateTimeEntry({ workDate: '2026-12-01', rubricCode: 'OVERTIME_50', quantityMilli: 1500 }), true);
  assert.throws(() => validateTimeEntry({ workDate: '2026-02-30', rubricCode: 'OT', quantityMilli: 1 }), /real YYYY-MM-DD/);
});
