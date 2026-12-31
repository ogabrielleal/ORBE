import { createHash } from 'node:crypto';
import { z } from 'zod';
import { addDays, block, info, isDate, monthEnd, nationalHolidays, warn, weekday, type Check } from './common.js';

/** One clock-in. The person comes as the file names them: CPF, code or name. */
export type Punch = {person: string; kind: 'cpf' | 'code' | 'name'; name?: string; date: string; time: string};
export type TimeFile = {format: 'AFD' | 'AEJ' | 'TABLE'; punches: Punch[]; notes: string[]};

const clock = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const stamp = (value: string) => {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):\d{2}[+-]\d{4}$/.exec(value.trim());
  return match && isDate(match[1]) && clock(match[2]!) ? {date: match[1], time: match[2]!} : null;
};
const cpf = (value: string) => value.replace(/\D/g, '').slice(-11).padStart(11, '0');

/** Official clock file (Portaria MTP 671/2021). Only the clock-ins (types 3 and 7) are used. */
export function readAfd(text: string): TimeFile {
  const punches: Punch[] = [], notes: string[] = []; let wrong = 0;
  for (const line of text.split(/\r?\n/)) {
    const type = line[9];
    if (!/^\d{9}[37]/.test(line) || line.startsWith('999999999')) continue;
    const moment = stamp(line.slice(10, 34)), id = line.slice(34, 46);
    if (!moment || !/^\s*\d{11,12}\s*$/.test(id) || (type !== '3' && type !== '7')) { wrong++; continue; }
    punches.push({person: cpf(id), kind: 'cpf', ...moment});
  }
  if (wrong) notes.push(`${wrong} marcações do arquivo não puderam ser lidas.`);
  return {format: 'AFD', punches, notes};
}
/** Official treated file. Clock-ins marked as disregarded stay out, and the ones typed by hand are counted. */
export function readAej(text: string): TimeFile {
  const people = new Map<string, {cpf: string; name: string}>(), punches: Punch[] = []; let dropped = 0, manual = 0, wrong = 0;
  const rows = text.split(/\r?\n/).filter(Boolean).map(line => line.split('|').map(field => field.trim()));
  for (const row of rows) if (row[0] === '03' && row[1] && row[2]) people.set(row[1], {cpf: cpf(row[2]), name: row[3] ?? ''});
  for (const row of rows) {
    if (row[0] !== '05') continue;
    const person = people.get(row[1] ?? ''), moment = stamp(row[2] ?? '');
    if (row[4] === 'D') { dropped++; continue; }
    if (!person || !moment) { wrong++; continue; }
    if (row[6] === 'I') manual++;
    punches.push({person: person.cpf, kind: 'cpf', name: person.name, ...moment});
  }
  const notes = [];
  if (dropped) notes.push(`${dropped} marcações desconsideradas no arquivo ficaram de fora.`);
  if (manual) notes.push(`${manual} marcações foram incluídas à mão no sistema de ponto.`);
  if (wrong) notes.push(`${wrong} marcações do arquivo não puderam ser lidas.`);
  return {format: 'AEJ', punches, notes};
}
export function officialFormat(text: string): 'AFD' | 'AEJ' | null {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  if (/^0000000001[12]/.test(first)) return 'AFD';
  return /^01\|[12]\|/.test(first) ? 'AEJ' : null;
}

export const mappingSchema = z.object({
  headerRow: z.number().int().min(-1).max(50), person: z.number().int().min(0).max(200), personKind: z.enum(['cpf', 'code', 'name']),
  date: z.number().int().min(0).max(200), dateOrder: z.enum(['dmy', 'mdy', 'ymd']), marks: z.array(z.number().int().min(0).max(200)).min(1).max(12)
}).strict().refine(m => !m.marks.includes(m.person) && m.date !== m.person, 'Cada coluna deve ter um uso.');
export type Mapping = z.output<typeof mappingSchema>;

const flat = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** The same layout next month has the same signature, so the confirmed columns are reused. */
export const signature = (header: string[]) => createHash('sha256').update(header.map(flat).join('|')).digest('hex');

/** The shape of a value, without the value: "Ana Lima" becomes "Aaa Aaaa" and 07:58 becomes 99:99. It is all that a model may see. */
export const shape = (value: string) => value.slice(0, 40).replace(/\p{Lu}/gu, 'A').replace(/\p{Ll}/gu, 'a').replace(/\d/g, '9');

function headerRow(rows: string[][]) {
  let best = 0, score = 0;
  rows.slice(0, 15).forEach((row, index) => {
    const value = row.map(flat).filter(t => /\b(cpf|nome|funcionario|colaborador|empregado|matricula|codigo|data|dia|entrada|saida|hora|marcacao|marcacoes|batida|batidas|ent|sai)\b/.test(t)).length;
    if (value > score) { best = index; score = value; }
  });
  return score >= 2 ? best : -1;
}
/** Day and month are told apart by any value above 12. When every date is ambiguous, the Brazilian order is used. */
export function dateOrder(values: string[]): Mapping['dateOrder'] {
  for (const value of values) {
    if (/^\d{4}[-/.]/.test(value.trim())) return 'ymd';
    const match = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(value.trim());
    if (match && Number(match[1]) > 12) return 'dmy';
    if (match && Number(match[2]) > 12) return 'mdy';
  }
  return 'dmy';
}
/** Suggestion by the names of the columns. A person always confirms it, with or without AI. */
export function suggestMapping(rows: string[][]): Mapping | null {
  const top = headerRow(rows);
  if (top < 0) return null;
  const header = rows[top]!.map(flat), find = (pattern: RegExp) => header.findIndex(h => pattern.test(h));
  const byCpf = find(/\bcpf\b/), byCode = find(/\b(matricula|codigo|cod|chapa|registro)\b/), byName = find(/\b(nome|funcionario|colaborador|empregado)\b/);
  const person = byCpf >= 0 ? byCpf : byCode >= 0 ? byCode : byName, date = find(/\b(data|dia)\b/);
  const marks = header.flatMap((h, i) => i !== date && i !== person && /\b(entrada|saida|volta|retorno|almoco|ent|sai|hora|horario|batida|batidas|marcacao|marcacoes|e\d|s\d)\b/.test(h) && !/\b(total|extra|extras|falta|faltas|atraso|saldo|noturn\w*|trabalhad\w*|previst\w*|normais)\b/.test(h) ? [i] : []);
  if (person < 0 || date < 0) return null;
  const both = marks.length ? marks : [date];
  return {headerRow: top, person, personKind: person === byCpf ? 'cpf' : person === byCode ? 'code' : 'name', date,
    dateOrder: dateOrder(rows.slice(top + 1, top + 200).map(r => r[date] ?? '')), marks: both.slice(0, 12)};
}

const serial = (value: string) => /^\d{5}(\.\d+)?$/.test(value) && Number(value) > 30_000 && Number(value) < 80_000;
function readDate(value: string, order: Mapping['dateOrder'], year: string) {
  const text = value.trim();
  if (serial(text)) return addDays('1899-12-30', Math.floor(Number(text)));
  const parts = order === 'ymd' ? /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text) : /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?/.exec(text);
  if (!parts) return null;
  const [y, m, d] = order === 'ymd' ? [parts[1]!, parts[2]!, parts[3]!] : order === 'dmy' ? [parts[3] ?? year, parts[2]!, parts[1]!] : [parts[3] ?? year, parts[1]!, parts[2]!];
  const day = `${y.length === 2 ? '20' + y : y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return isDate(day) ? day : null;
}
function readTimes(value: string, dated: boolean) {
  const text = value.trim();
  const part = serial(text) ? Number(text) % 1 : /^0?\.\d+$|^0$/.test(text) ? Number(text) : null;
  if (part !== null) {
    if (dated && !part) return [];
    const minutes = Math.round(part * 1440) % 1440;
    return [`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`];
  }
  return [...text.matchAll(/(?<!\d)([01]?\d|2[0-3])[:h]([0-5]\d)(?::[0-5]\d)?(?!\d)/gi)].map(m => `${m[1]!.padStart(2, '0')}:${m[2]}`);
}
export function readTable(rows: string[][], map: Mapping, year: string): TimeFile {
  const punches: Punch[] = []; let wrong = 0, last = '';
  for (const row of rows.slice(map.headerRow + 1)) {
    if (!row.some(cell => cell.trim())) continue;
    // Reports often write the name only on the first line of each person.
    const person = (row[map.person] ?? '').trim() || last, date = readDate(row[map.date] ?? '', map.dateOrder, year);
    if (person && !date && map.date !== map.person) { if ((row[map.person] ?? '').trim()) last = person; if ((row[map.date] ?? '').trim()) wrong++; continue; }
    if (!person || !date) { wrong++; continue; }
    last = person;
    for (const column of map.marks) for (const time of readTimes(row[column] ?? '', column === map.date))
      punches.push({person: map.personKind === 'cpf' ? cpf(person) : person, kind: map.personKind, date, time});
  }
  return {format: 'TABLE', punches, notes: wrong ? [`${wrong} linhas da planilha não puderam ser lidas.`] : []};
}
export const sameName = (a: string, b: string) => flat(a) === flat(b);

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const daySchema = z.object({date: z.string().refine(isDate, 'Data inválida.'), marks: z.array(z.string().refine(clock, 'Horário inválido.')).max(12), note: z.enum(['', 'ABSENCE', 'JUSTIFIED', 'LEAVE', 'OFF']).optional()}).strict();
export const timesheetSchema = z.object({
  journeyMinutes: z.number().int().min(60).max(720), workdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  people: z.array(z.object({employeeId: z.string().uuid(), days: z.array(daySchema).max(31)}).strict()).min(1).max(500),
  source: z.object({documentId: z.string().uuid().optional(), format: z.enum(['AFD', 'AEJ', 'TABLE', 'MANUAL'])}).strict(), justification: z.string().trim().max(1000).optional()
}).strict();
export type Timesheet = z.output<typeof timesheetSchema>;
export type Day = z.output<typeof daySchema>;

/** Groups the clock-ins by day. A shift that ends after midnight stays on the day it started, unless the gap is too long to be a shift. */
export function groupDays(punches: Punch[]): Day[] {
  const days = new Map<string, string[]>();
  for (const {date, time} of punches) { const list = days.get(date) ?? []; if (!list.includes(time)) list.push(time); days.set(date, list); }
  const sorted = [...days.keys()].sort();
  for (const date of sorted) {
    const list = days.get(date)!; list.sort();
    const next = days.get(addDays(date, 1)); next?.sort();
    if (list.length % 2 && next && next.length % 2 && next[0]! < '12:00' && minutes(list.at(-1)!) >= 16 * 60 && minutes(next[0]!) + 1440 - minutes(list.at(-1)!) <= 12 * 60) list.push(next.shift()!);
  }
  return sorted.map(date => ({date, marks: days.get(date)!})).filter(day => day.marks.length);
}
/** Worked minutes of a day, or null when a clock-in is missing. A mark earlier than the previous one is on the next day. */
export function worked(marks: string[]) {
  if (marks.length % 2) return null;
  let total = 0, previous = -1, shift = 0;
  const times = marks.map(mark => { let value = minutes(mark) + shift; if (value < previous) { shift += 1440; value += 1440; } previous = value; return value; });
  for (let i = 0; i < times.length; i += 2) total += times[i + 1]! - times[i]!;
  return total;
}
export type Totals = {workedMinutes: number; extraMinutes: number; restMinutes: number; shortMinutes: number; absences: number; incomplete: number};
/** Up to 10 minutes a day are not counted as extra or late (CLT, art. 58, § 1). Night hours and time banks stay for the office. */
export function totals(days: Day[], rules: {journeyMinutes: number; workdays: number[]; holidays: Set<string>}): Totals {
  const sum: Totals = {workedMinutes: 0, extraMinutes: 0, restMinutes: 0, shortMinutes: 0, absences: 0, incomplete: 0};
  for (const day of days) {
    const rest = !rules.workdays.includes(weekday(day.date)) || rules.holidays.has(day.date), time = worked(day.marks);
    if (time === null) { sum.incomplete++; continue; }
    sum.workedMinutes += time;
    if (rest) { sum.restMinutes += time; continue; }
    if (day.note === 'ABSENCE' && !time) { sum.absences++; continue; }
    if (day.note && !time) continue;
    const difference = time - rules.journeyMinutes;
    if (difference > 10) sum.extraMinutes += difference;
    else if (difference < -10 && day.note !== 'JUSTIFIED') sum.shortMinutes -= difference;
  }
  return sum;
}
export function checkTimesheet(input: Timesheet, facts: {competence: string; known: Map<string, string>; closed: boolean; today: string; holidays?: string[]}) {
  const checks: Check[] = [], year = Number(facts.competence.slice(0, 4)), holidays = new Set([...nationalHolidays(year).keys(), ...facts.holidays ?? []]);
  if (facts.closed) checks.push(block('CLOSED', 'A folha desta competência já foi fechada.'));
  if (input.people.some(p => !facts.known.has(p.employeeId))) checks.push(block('EMPLOYEE', 'Há funcionário que não está ativo nesta empresa.'));
  const end = monthEnd(facts.competence), until = end < facts.today ? end : facts.today;
  const people = input.people.map(person => {
    const name = facts.known.get(person.employeeId) ?? 'Funcionário', days = new Map(person.days.map(day => [day.date, day]));
    if (days.size !== person.days.length) checks.push(block('REPEATED', `${name}: há dia repetido.`));
    if (person.days.some(d => !d.date.startsWith(facts.competence))) checks.push(block('MONTH', `${name}: há dia fora do mês ${facts.competence.split('-').reverse().join('/')}.`));
    const missing: string[] = [];
    for (let day = facts.competence + '-01'; day <= until; day = addDays(day, 1))
      if (input.workdays.includes(weekday(day)) && !holidays.has(day) && !days.get(day)?.marks.length && !days.get(day)?.note) missing.push(day.slice(8));
    const sum = totals(person.days, {...input, holidays}), long = person.days.filter(d => (worked(d.marks) ?? 0) > input.journeyMinutes + 130).length;
    if (sum.incomplete) checks.push(block('ODD', `${name}: ${sum.incomplete} ${sum.incomplete === 1 ? 'dia tem' : 'dias têm'} entrada sem saída.`));
    if (missing.length) checks.push(warn('MISSING', `${name}: sem marcação nos dias ${missing.join(', ')}. Informe falta, folga ou afastamento.`));
    if (long) checks.push(warn('LONG', `${name}: mais de 2 horas extras em ${long} ${long === 1 ? 'dia' : 'dias'} (CLT, art. 59).`));
    return {employeeId: person.employeeId, ...sum};
  });
  checks.push(info('REVIEW', 'Adicional noturno, banco de horas e regras da convenção são conferidos pelo escritório.'));
  return {checks, people};
}
