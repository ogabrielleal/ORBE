import { z } from 'zod';
import { addDays, addMonths, block, br, daysBetween, info, isDate, nationalHolidays, warn, weekday, type Check } from './common.js';

const date = z.string().refine(isDate, 'Data inválida.');
export const vacationSchema = z.object({
  startDate: date, days: z.number().int().min(1).max(30), sellDays: z.number().int().min(0).max(10), advance13: z.boolean(), splitConsent: z.boolean(),
  absences: z.number().int().min(0).max(366), restDay: z.number().int().min(0).max(6), periodStart: date.optional(), justification: z.string().trim().max(1000).optional()
}).strict();
export type Vacation = z.output<typeof vacationSchema>;
export type Taken = {startsOn: string; days: number; sold?: number};
export type Period = {from: string; to: string; limit: string; entitled: number; used: number; left: number; parts: number[]; complete: boolean};

/** CLT, art. 130. */
export const entitledDays = (absences: number) => absences <= 5 ? 30 : absences <= 14 ? 24 : absences <= 23 ? 18 : absences <= 32 ? 12 : 0;

/** Periods of the contract up to the day. Days already taken are used from the oldest period on. */
export function vacationPeriods(admission: string, day: string, taken: Taken[], absences: Record<string, number> = {}): Period[] {
  const periods: Period[] = [];
  for (let year = 0; year < 80; year++) {
    const from = addMonths(admission, year * 12);
    if (from > day) break;
    const to = addDays(addMonths(admission, (year + 1) * 12), -1), entitled = entitledDays(absences[from] ?? 0);
    periods.push({from, to, limit: addDays(addMonths(admission, (year + 2) * 12), -1), entitled, used: 0, left: entitled, parts: [], complete: to < day});
  }
  for (const item of [...taken].sort((a, b) => a.startsOn < b.startsOn ? -1 : 1)) {
    const period = periods.find(p => p.left > 0 && p.to < item.startsOn) ?? periods.find(p => p.left > 0);
    if (!period) break;
    const total = item.days + (item.sold ?? 0);
    period.used += total; period.left = Math.max(0, period.left - total); period.parts.push(item.days);
  }
  return periods;
}
/** Without any record of vacations, an old contract most likely has a history that is not in the system. Never report it all as overdue. */
export function openPeriods(periods: Period[], taken: Taken[]) {
  const complete = periods.filter(p => p.complete && p.left > 0);
  const unknown = !taken.length && complete.length > 1;
  return {list: unknown ? complete.slice(-1) : complete, unknown};
}

export function checkVacation(input: Vacation, facts: {admission: string; status: string; today: string; taken: Taken[]; leaves: {startsOn: string; endsOn: string}[]; holidays?: Map<string, string>}) {
  const checks: Check[] = [], {startDate: start, days, sellDays} = input, end = addDays(start, days - 1);
  const bare = vacationPeriods(facts.admission, start, facts.taken), pending = openPeriods(bare, facts.taken);
  const target = input.periodStart ?? pending.list[0]?.from;
  const periods = target ? vacationPeriods(facts.admission, start, facts.taken, {[target]: input.absences}) : bare;
  const period = periods.find(p => p.from === target && p.complete);
  if (start < facts.admission) checks.push(block('ADMISSION', 'A data é anterior à admissão.'));
  if (facts.status !== 'active') checks.push(warn('STATUS', 'O cadastro indica que o funcionário está afastado.'));
  if (!period) {
    const first = addMonths(facts.admission, 12);
    checks.push(start < first ? block('TWELVE_MONTHS', `As férias só podem começar depois de 12 meses de contrato, a partir de ${br(first)} (CLT, art. 130).`)
      : block('NO_BALANCE', 'Não há período completo com dias de férias disponíveis.'));
    return {checks, periods, period: null, endDate: end, payBy: addDays(start, -2)};
  }
  if (pending.unknown) checks.push(warn('HISTORY', 'O sistema não tem o histórico de férias deste funcionário. Confira se os períodos anteriores já foram gozados.'));
  if (!period.entitled) checks.push(block('ABSENCES', 'Com mais de 32 faltas injustificadas no período, não há direito a férias (CLT, art. 130).'));
  else {
    const total = days + sellDays, sale = Math.floor(period.entitled / 3), rest = period.left - total, parts = [...period.parts, days];
    if (total > period.left) checks.push(block('BALANCE', `O período tem ${period.left} dias disponíveis e o pedido usa ${total}.`));
    if (sellDays > sale) checks.push(block('SALE', `Só é possível vender até ${sale} dias, um terço do direito (CLT, art. 143).`));
    if (days < 5) checks.push(block('MINIMUM', 'Cada parte das férias deve ter ao menos 5 dias corridos (CLT, art. 134).'));
    if (rest > 0 || period.parts.length) {
      if (!input.splitConsent) checks.push(block('CONSENT', 'Para dividir as férias, o funcionário precisa concordar (CLT, art. 134).'));
      if (parts.length > 3) checks.push(block('PARTS', 'As férias podem ser divididas em até 3 partes.'));
      if (parts.length === 3 && rest > 0) checks.push(block('PARTS', `Sobrariam ${rest} dias sem uma quarta parte possível.`));
      if (rest > 0 && rest < 5) checks.push(block('REST', `Sobrariam ${rest} dias, menos que o mínimo de 5 por parte.`));
      if (!parts.some(n => n >= 14) && rest < 14) checks.push(block('FOURTEEN', 'Uma das partes deve ter ao menos 14 dias corridos (CLT, art. 134).'));
    }
  }
  if (sellDays && facts.today > addDays(period.to, -15)) checks.push(warn('SALE_DATE', `O pedido de venda deveria ser feito até ${br(addDays(period.to, -15))} (CLT, art. 143). Depois disso, a empresa precisa concordar.`));
  const year = Number(start.slice(0, 4)), holidays = new Map([...nationalHolidays(year), ...nationalHolidays(year + 1), ...facts.holidays ?? []]);
  for (const ahead of [1, 2]) {
    const next = addDays(start, ahead), holiday = holidays.get(next);
    if (holiday || weekday(next) === input.restDay) {
      checks.push(block('START', `As férias não podem começar nos 2 dias antes de ${holiday ? 'feriado (' + holiday + ')' : 'descanso semanal'} em ${br(next)} (CLT, art. 134).`));
      break;
    }
  }
  const notice = daysBetween(facts.today, start);
  if (notice < 0) checks.push(block('PAST', 'A data de início já passou.'));
  else if (notice < 30) checks.push(warn('NOTICE', `O aviso deve ser dado 30 dias antes; faltam ${notice} (CLT, art. 135).`));
  if (end > period.limit) checks.push(warn('DOUBLE', `Parte das férias passa do prazo de ${br(period.limit)} e deve ser paga em dobro (CLT, art. 137).`));
  if (facts.leaves.some(l => l.startsOn <= end && l.endsOn >= start)) checks.push(block('OVERLAP', 'Já existe férias ou afastamento nesse período.'));
  checks.push(info('PAY', `O pagamento deve ser feito até ${br(addDays(start, -2))} (CLT, art. 145).`));
  return {checks, periods, period, endDate: end, payBy: addDays(start, -2)};
}
