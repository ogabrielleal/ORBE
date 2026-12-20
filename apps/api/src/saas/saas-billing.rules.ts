import { createHmac, timingSafeEqual } from 'node:crypto';

export type Discount = { type: 'percent' | 'fixed'; value: number } | null;
export interface InvoiceTotals { subtotalCents: number; discountCents: number; taxableCents: number; taxCents: number; totalCents: number; }

export function calculateInvoiceTotals(lineAmountsCents: number[], discount: Discount, taxRateBps: number): InvoiceTotals {
  if (lineAmountsCents.some((v) => !Number.isSafeInteger(v) || v < 0)) throw new Error('Invoice line amounts must be non-negative integer cents.');
  if (!Number.isSafeInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10000) throw new Error('Tax rate must be between 0 and 10000 basis points.');
  const subtotalCents = lineAmountsCents.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(subtotalCents)) throw new Error('Invoice subtotal exceeds safe integer cents.');
  let discountCents = 0;
  if (discount) {
    if (!Number.isSafeInteger(discount.value) || discount.value < 0) throw new Error('Discount value must be a non-negative integer.');
    discountCents = discount.type === 'percent'
      ? Math.min(subtotalCents, Math.floor(subtotalCents * Math.min(discount.value, 10000) / 10000))
      : Math.min(subtotalCents, discount.value);
  }
  const taxableCents = Math.max(0, subtotalCents - discountCents);
  const taxCents = Math.floor(taxableCents * taxRateBps / 10000);
  const totalCents = taxableCents + taxCents;
  if (![discountCents,taxCents,totalCents].every(Number.isSafeInteger)) throw new Error('Invoice total exceeds safe integer cents.');
  return { subtotalCents, discountCents, taxableCents, taxCents, totalCents };
}

export function calculateMeteredOverage(used: number, included: number, unitAmountCents: number) {
  if (![used,included].every(Number.isFinite) || used < 0 || included < 0) throw new Error('Usage quantities must be non-negative.');
  if (!Number.isSafeInteger(unitAmountCents) || unitAmountCents < 0) throw new Error('Overage price must be non-negative integer cents.');
  const quantity = Math.max(0, used - included);
  const amountCents = Math.round(quantity * unitAmountCents);
  if (!Number.isSafeInteger(amountCents)) throw new Error('Overage amount exceeds safe integer cents.');
  return { quantity, amountCents };
}

export function normalizeRecurringAmount(amountCents: number, interval: 'month' | 'year') {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) throw new Error('Recurring amount must be non-negative integer cents.');
  return interval === 'year' ? Math.round(amountCents / 12) : amountCents;
}

export function verifyMercadoPagoSignature(dataId: string, signature: string, requestId: string, secret: string, nowSeconds = Math.floor(Date.now()/1000), maxAgeSeconds = 300) {
  if (!secret || !dataId || !signature || !requestId) return false;
  const parts = Object.fromEntries(signature.split(',').map((part) => part.trim().split('=',2) as [string,string]));
  const ts = Number(parts.ts); const v1 = parts.v1;
  if (!Number.isSafeInteger(ts) || !v1 || !/^[0-9a-f]{64}$/i.test(v1) || Math.abs(nowSeconds-ts) > maxAgeSeconds) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${parts.ts};`;
  const expected = createHmac('sha256',secret).update(manifest).digest();
  const provided = Buffer.from(v1,'hex');
  return expected.length === provided.length && timingSafeEqual(expected,provided);
}

export function addBillingInterval(date: Date, interval: 'month' | 'year'): Date {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) throw new Error('Billing period start must be a valid date.');
  const result = new Date(date);
  const originalDay = result.getUTCDate();
  if (interval === 'month') result.setUTCDate(1);
  if (interval === 'year') result.setUTCDate(1);
  if (interval === 'month') result.setUTCMonth(result.getUTCMonth() + 1);
  else result.setUTCFullYear(result.getUTCFullYear() + 1);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(originalDay, lastDay));
  return result;
}

export function promoDiscountApplies(duration: 'once' | 'repeating' | 'forever', durationMonths: number | null, invoicesDiscounted: number): boolean {
  if (!Number.isSafeInteger(invoicesDiscounted) || invoicesDiscounted < 0) throw new Error('Discounted invoice count must be a non-negative integer.');
  if (duration === 'once') return invoicesDiscounted === 0;
  if (duration === 'forever') return true;
  if (duration === 'repeating') {
    if (!Number.isSafeInteger(durationMonths) || (durationMonths as number) < 1 || (durationMonths as number) > 24) throw new Error('Repeating coupon duration must be between 1 and 24 billing cycles.');
    return invoicesDiscounted < (durationMonths as number);
  }
  throw new Error('Unsupported coupon duration.');
}
