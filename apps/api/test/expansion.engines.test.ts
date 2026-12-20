import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCashProjection,
  calculateIrpf,
  decimalToCents,
  parseCsv,
  parseOfx,
  validateEngagementTransition,
  validateIrpfRules
} from '../src/expansion/expansion.engines.js';

const rules = {
  simplifiedDeductionRateBps: 2000,
  simplifiedDeductionCapCents: '30000',
  legalDeductionCapCents: null,
  annualExemptionCents: '0',
  brackets: [
    { upToCents: '100000', rateBps: 1000, deductionCents: '0' },
    { upToCents: '200000', rateBps: 2000, deductionCents: '10000' },
    { upToCents: null, rateBps: 3000, deductionCents: '30000' }
  ]
};

test('decimal money parser handles Brazilian thousands and decimal separators', () => {
  assert.equal(decimalToCents('1.234,56'), 123456n);
  assert.equal(decimalToCents('-123,45'), -12345n);
  assert.equal(decimalToCents('123.45'), 12345n);
});

test('IRPF calculation is deterministic and uses the active versioned rule pack', () => {
  validateIrpfRules(rules);
  const result = calculateIrpf([
    { itemType: 'income', amountCents: '150000', taxWithheldCents: '5000', taxable: true },
    { itemType: 'deduction', amountCents: '30000', deductible: true }
  ], rules, 'auto');
  assert.equal(result.taxableIncomeCents, '150000');
  assert.equal(result.selectedDeductionCents, '30000');
  assert.equal(result.taxableBaseCents, '120000');
  assert.equal(result.taxBeforeCreditsCents, '14000');
  assert.equal(result.taxDueCents, '9000');
  assert.equal(result.refundCents, '0');
  assert.equal(result.requiresTechnicalReview, true);
});

test('IRPF rules reject unsorted or non-final unlimited brackets', () => {
  assert.throws(() => validateIrpfRules({ ...rules, brackets: [rules.brackets[1]!, rules.brackets[0]!, rules.brackets[2]!] }));
  assert.throws(() => validateIrpfRules({ ...rules, brackets: [{ upToCents: null, rateBps: 0, deductionCents: '0' }, rules.brackets[1]!] }));
});

test('cash forecast applies overdue amounts on the first forecast day and uses integer cents', () => {
  const result = buildCashProjection({
    startDate: '2026-12-07',
    days: 3,
    openingCashCents: '10000',
    receivables: [{ dueDate: '2026-12-06', amountCents: '5000' }],
    payables: [{ dueDate: '2026-12-08', amountCents: '18000' }]
  });
  assert.equal(result.days[0]?.receiptsCents, '5000');
  assert.equal(result.days[1]?.paymentsCents, '18000');
  assert.equal(result.closingBalanceCents, '-3000');
  assert.equal(result.alertNegativeBalance, true);
});

test('OFX import reads transactions and determines credit/debit from signed amounts', () => {
  const ofx = `OFXHEADER:100\nDATA:OFXSGML\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>\n<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261206120000<TRNAMT>-123.45<FITID>TX-001<NAME>Fornecedor</STMTTRN>\n<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261207120000<TRNAMT>500.00<FITID>TX-002<NAME>Cliente</STMTTRN>\n</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const rows = parseOfx(ofx);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.direction, 'debit');
  assert.equal(rows[0]?.amountCents, '12345');
  assert.equal(rows[1]?.direction, 'credit');
  assert.equal(rows[1]?.postedAt, '2026-12-07');
});

test('CSV import supports semicolon files, decimal comma and Brazilian dates', () => {
  const rows = parseCsv('Data;Descricao;Valor;ID\n07/12/2026;Cliente A;1.234,56;A-1\n08/12/2026;Fornecedor B;-20,00;B-1');
  assert.equal(rows[0]?.postedAt, '2026-12-07');
  assert.equal(rows[0]?.amountCents, '123456');
  assert.equal(rows[0]?.direction, 'credit');
  assert.equal(rows[1]?.direction, 'debit');
});

test('engagement lifecycle blocks skipped review and closed-project reopening', () => {
  assert.doesNotThrow(() => validateEngagementTransition('in_progress', 'in_review'));
  assert.throws(() => validateEngagementTransition('in_progress', 'delivered'));
  assert.throws(() => validateEngagementTransition('closed', 'in_progress'));
});
