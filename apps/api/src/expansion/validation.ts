import { BadRequestException } from '@nestjs/common';
import { toCents } from './expansion.engines.js';

export function parseCents(value: string | number | bigint, field = 'amountCents'): bigint {
  try { return toCents(value, field); }
  catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Valor monetário inválido.'); }
}

export function isIsoDate(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4)), month = Number(value.slice(5, 7)), day = Number(value.slice(8));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
