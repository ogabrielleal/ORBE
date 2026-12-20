import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { addBillingInterval, calculateInvoiceTotals, calculateMeteredOverage, normalizeRecurringAmount, promoDiscountApplies, verifyMercadoPagoSignature } from '../src/saas/saas-billing.rules.js';

const now = 1_800_000_000;
const secret = 'mp-test-secret';

test('invoice totals use integer cents, basis-point discounts and taxes', () => {
  const result = calculateInvoiceTotals([10000,2000,1000],{type:'percent',value:1000},500);
  assert.deepEqual(result,{subtotalCents:13000,discountCents:1300,taxableCents:11700,taxCents:585,totalCents:12285});
});

test('fixed discounts are capped at subtotal and never create negative invoices', () => {
  const result = calculateInvoiceTotals([5000],{type:'fixed',value:9000},0);
  assert.equal(result.discountCents,5000);
  assert.equal(result.totalCents,0);
});

test('metered overage is zero inside allowance and charged only above it', () => {
  assert.deepEqual(calculateMeteredOverage(80,100,25),{quantity:0,amountCents:0});
  assert.deepEqual(calculateMeteredOverage(125,100,25),{quantity:25,amountCents:625});
});

test('annual recurring price is normalized to a monthly equivalent', () => {
  assert.equal(normalizeRecurringAmount(120000,'year'),10000);
  assert.equal(normalizeRecurringAmount(9900,'month'),9900);
});

test('Mercado Pago webhook signature verifies canonical manifest and rejects replay', () => {
  const dataId='PAY-123'; const requestId='req-123'; const ts=String(now);
  const manifest=`id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const signature=createHmac('sha256',secret).update(manifest).digest('hex');
  assert.equal(verifyMercadoPagoSignature(dataId,`ts=${ts},v1=${signature}`,requestId,secret,now),true);
  assert.equal(verifyMercadoPagoSignature(dataId,`ts=${ts},v1=${signature}`,requestId,secret,now+600),false);
  assert.equal(verifyMercadoPagoSignature(dataId,`ts=${ts},v1=${'0'.repeat(64)}`,requestId,secret,now),false);
});


test('monthly billing periods clamp month-end dates without skipping a month', () => {
  assert.equal(addBillingInterval(new Date('2026-01-31T10:00:00.000Z'),'month').toISOString(),'2026-02-28T10:00:00.000Z');
  assert.equal(addBillingInterval(new Date('2024-02-29T10:00:00.000Z'),'year').toISOString(),'2025-02-28T10:00:00.000Z');
});

test('coupon duration applies once, for a bounded number of cycles, or forever', () => {
  assert.equal(promoDiscountApplies('once',null,0),true);
  assert.equal(promoDiscountApplies('once',null,1),false);
  assert.equal(promoDiscountApplies('repeating',3,2),true);
  assert.equal(promoDiscountApplies('repeating',3,3),false);
  assert.equal(promoDiscountApplies('forever',null,100),true);
});

test('coupon duration rejects invalid billing-cycle counts', () => {
  assert.throws(() => promoDiscountApplies('repeating',0,0));
  assert.throws(() => promoDiscountApplies('once',null,-1));
});
