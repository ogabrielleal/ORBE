/** Exact monetary arithmetic. All monetary inputs/outputs are integer cents encoded as strings. */
export type Cents = string | number | bigint;

export function toBigIntCents(value: Cents, field = 'amountCents'): bigint {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error(`${field} must be a safe integer number of cents or an integer string.`);
    return BigInt(value);
  }
  if (typeof value === 'bigint') return value;
  if (!/^-?\d+$/.test(value)) throw new Error(`${field} must be an integer string representing cents.`);
  return BigInt(value);
}

export function roundRatio(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('Denominator must be positive.');
  const sign = numerator < 0n ? -1n : 1n;
  const absolute = numerator < 0n ? -numerator : numerator;
  const quotient = absolute / denominator;
  const remainder = absolute % denominator;
  return sign * (quotient + (remainder * 2n >= denominator ? 1n : 0n));
}

export function mulBps(amountCents: bigint, rateBps: number): bigint {
  if (!Number.isSafeInteger(rateBps) || rateBps < 0) throw new Error('Rate in basis points must be a non-negative safe integer.');
  return roundRatio(amountCents * BigInt(rateBps), 10_000n);
}

export function divRound(amount: bigint, divisor: number): bigint {
  if (!Number.isSafeInteger(divisor) || divisor <= 0) throw new Error('Divisor must be a positive safe integer.');
  return roundRatio(amount, BigInt(divisor));
}

export function sumCents(values: bigint[]): bigint {
  return values.reduce((total, value) => total + value, 0n);
}

export function asCents(value: bigint): string { return value.toString(); }

export function assertNonNegative(value: bigint, field: string): void {
  if (value < 0n) throw new Error(`${field} cannot be negative.`);
}

export function progressiveTax(baseCents: bigint, bands: Array<{ upToCents: Cents | null; rateBps: number; deductionCents?: Cents }>): { amount: bigint; bandIndex: number; rateBps: number; deduction: bigint } {
  assertNonNegative(baseCents, 'taxBaseCents');
  if (!bands.length) throw new Error('Progressive tax requires at least one approved band.');
  let previous: bigint | null = null;
  for (let index = 0; index < bands.length; index++) {
    const band = bands[index]!;
    const upper = band.upToCents === null ? null : toBigIntCents(band.upToCents, 'upToCents');
    if (upper !== null && (upper < 0n || (previous !== null && upper <= previous))) throw new Error('Progressive bands must have strictly increasing upper limits.');
    if (upper === null && index !== bands.length - 1) throw new Error('Only the final progressive band may have no upper limit.');
    if (baseCents <= (upper ?? baseCents)) {
      const deduction = toBigIntCents(band.deductionCents ?? '0', 'deductionCents');
      if(deduction<0n)throw new Error('Progressive band deduction cannot be negative.');
      const calculated = mulBps(baseCents, band.rateBps) - deduction;
      return { amount: calculated > 0n ? calculated : 0n, bandIndex: index, rateBps: band.rateBps, deduction };
    }
    previous = upper;
  }
  throw new Error('No progressive band covers the supplied base. Add a final open-ended band.');
}

export function assertValidCompetence(value: string): void {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new Error('Competence must use YYYY-MM.');
}

export function isRealIsoDate(value:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(`${value}T00:00:00Z`);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
