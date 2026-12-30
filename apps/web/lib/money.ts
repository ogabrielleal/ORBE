/** Cents to text in the currency of the record. */
export const currency = (cents: unknown, code = 'BRL') =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code }).format((Number(cents) || 0) / 100);

/** Typed amount to cents, without floating point. An unreadable amount becomes '0', which the API refuses where a value is required. */
export function moneyCents(value: string, signed = false): string {
  const match = String(value ?? '').trim().replace(',', '.').match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!match || (match[1] && !signed)) return '0';
  const cents = BigInt(match[2] ?? '0') * 100n + BigInt((match[3] ?? '').padEnd(2, '0'));
  return (match[1] ? -cents : cents).toString();
}
