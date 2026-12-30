/** Dates are YYYY-MM-DD texts. Everything here is pure: no clock, network or database. */
export type Check = {level: 'block' | 'warn' | 'info'; code: string; text: string};
export const block = (code: string, text: string): Check => ({level: 'block', code, text});
export const warn = (code: string, text: string): Check => ({level: 'warn', code, text});
export const info = (code: string, text: string): Check => ({level: 'info', code, text});

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value);
}
const at = (day: string) => Date.parse(day + 'T00:00:00Z');
const text = (time: number) => new Date(time).toISOString().slice(0, 10);
export const addDays = (day: string, days: number) => text(at(day) + days * 86_400_000);
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / 86_400_000);
export const weekday = (day: string) => new Date(at(day)).getUTCDay();
/** The 31st plus one month is the last day of the next month, and 29 February plus one year is the 28th. */
export function addMonths(day: string, months: number) {
  const date = new Date(at(day)), wanted = date.getUTCDate();
  date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(wanted, last));
  return date.toISOString().slice(0, 10);
}
export const br = (day: string) => day.split('-').reverse().join('/');
export function completedYears(from: string, to: string) {
  let years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  if (addMonths(from, years * 12) > to) years--;
  return Math.max(0, years);
}
export const monthEnd = (competence: string) => addDays(addMonths(competence + '-01', 1), -1);

/** National holidays set by federal law, plus Good Friday, which cities declare. State and city ones come from the calendar of the portal. */
export function nationalHolidays(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), sum = h + l - 7 * m + 114;
  const easter = `${year}-${String(Math.floor(sum / 31)).padStart(2, '0')}-${String(sum % 31 + 1).padStart(2, '0')}`;
  return new Map<string, string>([[`${year}-01-01`, 'Confraternização Universal'], [addDays(easter, -2), 'Sexta-feira Santa'], [`${year}-04-21`, 'Tiradentes'],
    [`${year}-05-01`, 'Dia do Trabalho'], [`${year}-09-07`, 'Independência'], [`${year}-10-12`, 'Nossa Senhora Aparecida'], [`${year}-11-02`, 'Finados'],
    [`${year}-11-15`, 'Proclamação da República'], [`${year}-11-20`, 'Dia da Consciência Negra'], [`${year}-12-25`, 'Natal']]);
}
