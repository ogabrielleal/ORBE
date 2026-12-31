import { cents, clockTimes, entryNames, hoursMilli, isDay, lastDay, milliHours, milliText, shiftDay, amount, type Kind } from './portal.ts';

export type EntryLine = {employeeId: string; type: string; text: string; note: string};
export type TimeDay = {date: string; text: string; note: string};
export type Form = {employeeId: string; competence: string; sector: string; data: Record<string, any>};
export type Payload = {employeeId?: string; competence?: string; sector?: string; data: Record<string, unknown>};

const starts: Record<Kind, () => Record<string, any>> = {
  GENERAL: () => ({subject: '', description: ''}),
  ADMISSION: () => ({mode: 'full', person: {nationality: '105', birthCountry: '105', dependents: []}, contract: {category: '101', salaryUnit: '5', type: '1'}, schedule: {regime: '1', weeklyHours: '44', kind: '4', partTime: '0'}, transport: {}, benefits: [], examDate: ''}),
  VACATION: () => ({startDate: '', days: '30', sellDays: '0', advance13: false, splitConsent: false, absences: '0', restDay: '0', periodStart: ''}),
  TERMINATION: () => ({reason: '', date: '', notice: '', contractEnd: '', overdueDays: '0', fgtsBalanceCents: '', averageCents: '', dependents: '0', impediment: 'unknown'}),
  ENTRIES: () => ({items: [{employeeId: '', type: '', text: '', note: ''}]}),
  TIMESHEET: () => ({journey: '8:00', workdays: [1, 2, 3, 4, 5], people: [], source: {format: 'MANUAL'}}),
  ABSENCE: () => ({leaveType: '', startDate: '', endDate: ''}),
  CHANGE: () => ({change: '', effectiveDate: '', newSalaryCents: '', details: ''})
};
export const newForm = (kind: Kind, competence: string, employeeId = ''): Form => ({employeeId, competence, sector: 'GENERAL', data: {...starts[kind](), justification: ''}});

const whole = (value: unknown, max: number) => /^\d{1,3}$/.test(String(value ?? '')) && Number(value) <= max ? Number(value) : null;
/** Leaves out the fields that are still empty. */
const filled = (data: Record<string, any>) => Object.fromEntries(Object.entries(data).filter(([, v]) => v !== '' && v !== undefined && v !== null));
const minutes = (text: string) => { const milli = hoursMilli(text); return Math.round(milli * 60 / 1000); };

/** What goes to the API, or what is still missing before anything can be checked. */
export function toPayload(kind: Kind, form: Form): {payload: Payload} | {missing: string} {
  const d = form.data, why = String(d.justification ?? '').trim() ? {justification: d.justification.trim()} : {};
  if (kind === 'GENERAL') return String(d.subject).trim().length < 3 || String(d.description).trim().length < 3 ? {missing: 'Escreva o assunto e a descrição.'} : {payload: {sector: form.sector, data: {subject: d.subject, description: d.description, ...why}}};
  if (kind === 'ADMISSION') return {payload: {data: {...d, contract: filled(d.contract), schedule: filled(d.schedule), transport: filled(d.transport), person: {...filled(d.person), dependents: (d.person.dependents ?? []).filter((x: any) => x.name.trim().length > 1 && isDay(x.birthDate) && x.relation)}, ...why}}};
  if (kind === 'ENTRIES') {
    const lines = d.items as EntryLine[], items = lines.filter(i => i.employeeId || i.type || i.text.trim()).map(i => ({employeeId: i.employeeId, type: i.type, value: entryValue(i.type, i.text), ...(i.note.trim() ? {note: i.note.trim()} : {})}));
    if (!form.competence) return {missing: 'Escolha a competência.'};
    if (!items.length || items.some(i => !i.employeeId || !i.type || !i.value)) return {missing: 'Em cada linha, escolha o funcionário e o lançamento e informe o valor.'};
    return {payload: {competence: form.competence, data: {items, ...why}}};
  }
  if (kind === 'TIMESHEET') {
    const people = d.people as {employeeId: string; days: TimeDay[]}[], journey = minutes(d.journey);
    if (!form.competence) return {missing: 'Escolha a competência.'};
    if (!people.length || people.some(p => !p.employeeId)) return {missing: 'Importe um arquivo ou escolha um funcionário para digitar os horários.'};
    if (journey < 60 || journey > 720) return {missing: 'Informe a jornada diária, como 8:00.'};
    if (!d.workdays.length) return {missing: 'Marque os dias de trabalho.'};
    const wrong = people.flatMap(p => p.days).find(day => clockTimes(day.text) === null);
    if (wrong) return {missing: `Confira os horários do dia ${wrong.date.split('-').reverse().join('/')}. Use o formato 08:00 12:00 13:00 17:00.`};
    return {payload: {competence: form.competence, data: {journeyMinutes: journey, workdays: d.workdays, source: d.source, ...why,
      people: people.map(p => ({employeeId: p.employeeId, days: p.days.map(day => ({date: day.date, marks: clockTimes(day.text)!, ...(day.note ? {note: day.note} : {})})).filter(day => day.marks.length || day.note)}))}}};
  }
  if (!form.employeeId) return {missing: 'Escolha o funcionário.'};
  const employeeId = form.employeeId;
  if (kind === 'VACATION') {
    const days = whole(d.days, 30), sellDays = whole(d.sellDays, 10), absences = whole(d.absences, 366);
    if (!isDay(d.startDate) || !days || sellDays === null || absences === null) return {missing: 'Informe a data de início e a quantidade de dias.'};
    return {payload: {employeeId, data: {startDate: d.startDate, days, sellDays, absences, advance13: d.advance13, splitConsent: d.splitConsent, restDay: Number(d.restDay), ...(isDay(d.periodStart) ? {periodStart: d.periodStart} : {}), ...why}}};
  }
  if (kind === 'TERMINATION') {
    const overdueDays = whole(d.overdueDays, 90), dependents = whole(d.dependents, 20);
    if (!d.reason || !isDay(d.date) || !d.notice) return {missing: 'Informe o motivo, a data e o aviso-prévio.'};
    if (d.reason.startsWith('TERM_') && !isDay(d.contractEnd)) return {missing: 'Informe a data de término prevista no contrato.'};
    if (overdueDays === null || dependents === null) return {missing: 'Confira os dias de férias vencidas e os dependentes.'};
    return {payload: {employeeId, data: {reason: d.reason, date: d.date, notice: d.notice, overdueDays, dependents, impediment: d.impediment, ...filled({fgtsBalanceCents: d.fgtsBalanceCents, averageCents: d.averageCents}), ...(d.reason.startsWith('TERM_') ? {contractEnd: d.contractEnd} : {}), ...why}}};
  }
  if (kind === 'ABSENCE') return !d.leaveType || !isDay(d.startDate) || !isDay(d.endDate) ? {missing: 'Informe o motivo, o início e o fim.'} : {payload: {employeeId, data: {leaveType: d.leaveType, startDate: d.startDate, endDate: d.endDate, ...why}}};
  if (!d.change || !isDay(d.effectiveDate) || String(d.details).trim().length < 3) return {missing: 'Escolha o que muda, a partir de quando, e descreva a alteração.'};
  return {payload: {employeeId, data: {change: d.change, effectiveDate: d.effectiveDate, details: d.details, ...(d.change === 'SALARY' && d.newSalaryCents ? {newSalaryCents: d.newSalaryCents} : {}), ...why}}};
}
/** Hours and days go in thousandths and money in cents. Zero means that the text could not be read. */
export function entryValue(type: string, text: string): number {
  const unit = entryNames[type]?.unit;
  return unit === 'money' ? Number(cents(text) || 0) : unit === 'hours' ? hoursMilli(text) : unit === 'days' && !text.includes(':') ? hoursMilli(text) : 0;
}
export const entryText = (type: string, value: number) => entryNames[type]?.unit === 'money' ? amount(String(value)) : entryNames[type]?.unit === 'days' ? milliText(value) : milliHours(value);

export type PreviousEntries = {competence: string; items: {employeeId: string; type: string; value: number}[]; left: number};
/** Usually the same every month. The others depend on what happened and start unmarked. */
export const monthlyEntries = ['HEALTH_PLAN', 'LOAN', 'ALIMONY'];
/** Copies the chosen kinds of the month before. What is already in the form stays, and notes are not copied because they are about that month. */
export function repeatEntries(lines: EntryLine[], items: PreviousEntries['items'], types: string[]): {lines: EntryLine[]; added: number} {
  const have = new Set(lines.map(l => l.employeeId + l.type)), fresh = items.filter(i => types.includes(i.type) && !have.has(i.employeeId + i.type)).map(i => ({employeeId: i.employeeId, type: i.type, text: entryText(i.type, i.value), note: ''}));
  return {lines: fresh.length ? [...lines.filter(l => l.employeeId || l.text.trim()), ...fresh] : lines, added: fresh.length};
}

/** Opens a saved draft in the form again. */
export function fromSaved(kind: Kind, saved: {employeeId: string | null; competence: string | null; sector: string; data: Record<string, any>}, competence: string): Form {
  const base = newForm(kind, saved.competence ?? competence, saved.employeeId ?? ''), d = saved.data;
  base.sector = saved.sector;
  if (kind === 'ADMISSION') base.data = {...base.data, ...d, person: {dependents: [], ...d.person}, contract: {...d.contract}, schedule: {...d.schedule}, transport: {...d.transport}};
  else if (kind === 'ENTRIES') base.data = {justification: d.justification ?? '', items: d.items.map((i: any) => ({employeeId: i.employeeId, type: i.type, text: entryText(i.type, i.value), note: i.note ?? ''}))};
  else if (kind === 'TIMESHEET') base.data = {justification: d.justification ?? '', journey: `${Math.floor(d.journeyMinutes / 60)}:${String(d.journeyMinutes % 60).padStart(2, '0')}`, workdays: d.workdays, source: d.source, people: d.people.map((p: any) => ({employeeId: p.employeeId, days: monthDays(base.competence, p.days)}))};
  else base.data = {...base.data, ...Object.fromEntries(Object.entries(d).map(([key, value]) => [key, typeof value === 'number' ? String(value) : value]))};
  return base;
}
/** Every day of the month, with what is already known of each one. */
export function monthDays(competence: string, known: {date: string; marks: string[]; note?: string}[] = []): TimeDay[] {
  const have = new Map(known.map(day => [day.date, day])), end = lastDay(competence), days: TimeDay[] = [];
  for (let date = competence + '-01'; date <= end; date = shiftDay(date, 1)) { const day = have.get(date); days.push({date, text: day?.marks.join(' ') ?? '', note: day?.note ?? ''}); }
  return days;
}
