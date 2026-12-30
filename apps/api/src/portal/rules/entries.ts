import { z } from 'zod';
import { block, isDate, warn, type Check } from './common.js';

/** What the client can launch. The office maps each one to a rubric of its approved payroll pack. */
export const entryTypes = {
  OVERTIME_50: {label: 'Hora extra 50%', unit: 'hours', nature: 'earning'}, OVERTIME_100: {label: 'Hora extra 100%', unit: 'hours', nature: 'earning'},
  NIGHT: {label: 'Adicional noturno', unit: 'hours', nature: 'earning'}, COMMISSION: {label: 'Comissão', unit: 'money', nature: 'earning'},
  BONUS: {label: 'Prêmio ou gratificação', unit: 'money', nature: 'earning'}, REFUND: {label: 'Reembolso', unit: 'money', nature: 'earning'},
  ABSENCE: {label: 'Falta', unit: 'days', nature: 'deduction'}, LATE: {label: 'Atraso', unit: 'hours', nature: 'deduction'},
  ADVANCE: {label: 'Adiantamento', unit: 'money', nature: 'deduction'}, VOUCHER: {label: 'Vale', unit: 'money', nature: 'deduction'},
  LOAN: {label: 'Empréstimo', unit: 'money', nature: 'deduction'}, ALIMONY: {label: 'Pensão alimentícia', unit: 'money', nature: 'deduction'},
  HEALTH_PLAN: {label: 'Plano de saúde', unit: 'money', nature: 'deduction'}, COPAY: {label: 'Coparticipação', unit: 'money', nature: 'deduction'},
  OTHER_EARNING: {label: 'Outro provento', unit: 'money', nature: 'earning'}, OTHER_DEDUCTION: {label: 'Outro desconto', unit: 'money', nature: 'deduction'}
} as const;
export type EntryType = keyof typeof entryTypes;
const codes = Object.keys(entryTypes) as [EntryType, ...EntryType[]];
/** Hours and days travel in thousandths, and money in cents, so no value depends on decimals. */
export const entriesSchema = z.object({
  items: z.array(z.object({employeeId: z.string().uuid(), type: z.enum(codes), value: z.number().int().min(1).max(1_000_000_000), note: z.string().trim().max(300).optional()}).strict()).min(1).max(1000),
  justification: z.string().trim().max(1000).optional()
}).strict();
export type Entries = z.output<typeof entriesSchema>;
export function checkEntries(input: Entries, facts: {known: Set<string>; closed: boolean; late: boolean}): Check[] {
  const checks: Check[] = [], seen = new Set<string>();
  if (facts.closed) checks.push(block('CLOSED', 'A folha desta competência já foi fechada. Fale com o escritório sobre folha complementar.'));
  if (facts.late) checks.push(warn('LATE', 'O prazo para enviar os lançamentos deste mês já passou.'));
  if (input.items.some(i => !facts.known.has(i.employeeId))) checks.push(block('EMPLOYEE', 'Há funcionário que não está ativo nesta empresa.'));
  for (const item of input.items) {
    const key = item.employeeId + item.type, {unit, label} = entryTypes[item.type];
    if (seen.has(key)) checks.push(warn('REPEATED', `${label} aparece mais de uma vez para o mesmo funcionário.`));
    seen.add(key);
    if (unit === 'hours' && item.value > 300_000) checks.push(block('HOURS', `${label} passa de 300 horas no mês.`));
    else if (item.type.startsWith('OVERTIME') && item.value > 60_000) checks.push(warn('OVERTIME', `${label} acima de 60 horas no mês. O limite usual é 2 horas por dia (CLT, art. 59).`));
    if (unit === 'days' && item.value > 31_000) checks.push(block('DAYS', `${label} passa de 31 dias.`));
  }
  return checks.filter((c, i) => checks.findIndex(o => o.text === c.text) === i);
}

const date = z.string().refine(isDate, 'Data inválida.');
const why = z.string().trim().max(1000).optional();
export const absenceSchema = z.object({leaveType: z.enum(['SICK_LEAVE', 'MATERNITY', 'PATERNITY', 'UNPAID', 'OTHER']), startDate: date, endDate: date, justification: why}).strict();
export const changeSchema = z.object({change: z.enum(['SALARY', 'ROLE', 'SCHEDULE', 'WORKPLACE', 'PERSONAL', 'EXPERIENCE']), effectiveDate: date,
  newSalaryCents: z.string().regex(/^\d{1,12}$/).optional(), details: z.string().trim().min(3).max(1000), justification: why}).strict();
export const generalSchema = z.object({subject: z.string().trim().min(3).max(140), description: z.string().trim().min(3).max(4000), justification: why}).strict();
