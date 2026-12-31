import { z } from 'zod';
import { asCents, mulBps, roundRatio } from '../../engines/money.js';
import { salaryBalance, type PayrollRulePack } from '../../engines/payroll/payroll.engine.js';
import { settleLines, type Line } from '../../engines/payroll/settlement.js';
import { addDays, addMonths, block, br, completedYears, daysBetween, info, isDate, monthEnd, warn, type Check } from './common.js';

export const reasons = ['NO_CAUSE', 'RESIGNATION', 'CAUSE', 'AGREEMENT', 'TERM_END', 'TERM_EARLY_COMPANY', 'TERM_EARLY_EMPLOYEE', 'DEATH'] as const;
const cents = z.string().regex(/^\d{1,12}$/);
const date = z.string().refine(isDate, 'Data inválida.');
export const terminationSchema = z.object({
  reason: z.enum(reasons), date, notice: z.enum(['worked', 'paid', 'waived', 'missed']), contractEnd: date.optional(), overdueDays: z.number().int().min(0).max(90),
  fgtsBalanceCents: cents.optional(), averageCents: cents.optional(), dependents: z.number().int().min(0).max(20), impediment: z.enum(['no', 'yes', 'unknown']),
  justification: z.string().trim().max(1000).optional()
}).strict();
export type Termination = z.output<typeof terminationSchema>;

/** Calendar months with 15 days or more. */
export function thirteenthMonths(from: string, to: string) {
  let count = 0;
  for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = addMonths(month + '-01', 1).slice(0, 7)) {
    const start = month + '-01' > from ? month + '-01' : from, last = monthEnd(month), end = last < to ? last : to;
    if (daysBetween(start, end) + 1 >= 15) count++;
  }
  return count;
}
/** Months of the current vacation period, with the last fraction of 15 days or more. */
export function vacationMonths(admission: string, to: string) {
  const from = addMonths(admission, completedYears(admission, addDays(to, 1)) * 12);
  let months = 0;
  while (months < 12 && addDays(addMonths(from, months + 1), -1) <= to) months++;
  if (months < 12 && daysBetween(addMonths(from, months), to) + 1 >= 15) months++;
  return months;
}
export type PreviewLine = {code: string; label: string; detail: string; amountCents: string; kind: 'earning' | 'deduction'};

/** An estimate for the client. It is never stored as a payroll run, and what is unknown is listed instead of being assumed. */
export function previewTermination(input: Termination, facts: {admission: string; salaryCents: bigint; today: string}, pack?: PayrollRulePack) {
  const checks: Check[] = [], missing: string[] = [], lines: PreviewLine[] = [], taxed: Line[] = [];
  const {reason, date: end} = input, salary = facts.salaryCents + BigInt(input.averageCents ?? 0);
  if (end < facts.admission) checks.push(block('DATE', 'O desligamento é anterior à admissão.'));
  if (input.impediment === 'yes') checks.push(block('STABILITY', 'Há impedimento legal informado, como estabilidade ou afastamento. Fale com o escritório antes de desligar.'));
  if (input.impediment === 'unknown') checks.push(warn('STABILITY', 'Confirme se não há estabilidade: gestação, acidente de trabalho, CIPA, dirigente sindical ou afastamento.'));
  if (reason === 'CAUSE') checks.push(warn('CAUSE', 'A justa causa precisa de prova e pode ser revista na Justiça. O escritório vai analisar antes.'));
  if (reason.startsWith('TERM_') && !input.contractEnd) checks.push(block('CONTRACT_END', 'Informe a data prevista para o fim do contrato.'));
  if (end < facts.today) checks.push(warn('PAST', 'A data já passou. O prazo de pagamento está correndo.'));

  const years = completedYears(facts.admission, end), noticeDays = Math.min(90, 30 + 3 * years);
  const full = reason === 'NO_CAUSE', deal = reason === 'AGREEMENT', paid = input.notice === 'paid' && (full || deal) ? noticeDays : 0;
  const projected = full && paid ? addDays(end, paid) : end;
  const all = {socialSecurity: true, incomeTax: true, fgts: true}, none = {socialSecurity: false, incomeTax: false, fgts: false};
  const add = (code: string, label: string, detail: string, amount: bigint, group: Line['group'], incidences: Line['incidences']) => {
    if (amount <= 0n) return;
    lines.push({code, label, detail, amountCents: asCents(amount), kind: 'earning'});
    taxed.push({code, amountCents: asCents(amount), group, incidences});
  };
  if (!checks.some(c => c.level === 'block')) {
    const monthDays = Number(monthEnd(end.slice(0, 7)).slice(8)), first = facts.admission.slice(0, 7) === end.slice(0, 7) ? Number(facts.admission.slice(8)) : 1;
    const worked = Number(end.slice(8)) - first + 1;
    add('SALARY', 'Saldo de salário', `${worked} dias`, salaryBalance(salary, worked, 30, monthDays), 'MONTHLY', all);
    if (paid) add('NOTICE', 'Aviso-prévio indenizado', deal ? `metade de ${paid} dias` : `${paid} dias`, roundRatio(salary * BigInt(paid), deal ? 60n : 30n), 'MONTHLY', {...none, fgts: true});
    if (reason !== 'CAUSE') {
      // The notice may end in the next year, which opens a second 13th salary.
      for (let year = Number(end.slice(0, 4)); year <= Number(projected.slice(0, 4)); year++) {
        const from = `${year}-01-01`, to = `${year}-12-31`, months = thirteenthMonths(facts.admission > from ? facts.admission : from, projected < to ? projected : to);
        add('THIRTEENTH', `13º de ${year}`, `${months}/12`, roundRatio(salary * BigInt(months), 12n), 'THIRTEENTH', all);
      }
      const vacation = vacationMonths(facts.admission, projected);
      add('VACATION', 'Férias proporcionais + 1/3', `${vacation}/12`, roundRatio(salary * BigInt(vacation) * 4n, 36n), 'EXEMPT', none);
    }
    if (input.overdueDays) add('OVERDUE', 'Férias vencidas + 1/3', `${input.overdueDays} dias`, roundRatio(salary * BigInt(input.overdueDays) * 4n, 90n), 'EXEMPT', none);
    if (reason === 'TERM_EARLY_COMPANY' && input.contractEnd! > end) {
      const left = daysBetween(end, input.contractEnd!);
      add('EARLY_END', 'Indenização pela quebra do contrato', `metade de ${left} dias (CLT, art. 479)`, roundRatio(salary * BigInt(left), 60n), 'EXEMPT', none);
    }
  }
  if (reason === 'TERM_EARLY_EMPLOYEE') missing.push('Eventual indenização devida pelo funcionário (CLT, art. 480).');
  if (deal && paid) missing.push('Efeito do aviso indenizado no 13º e nas férias, que o escritório confirma em rescisão por acordo.');
  let discount = 0n;
  if (reason === 'RESIGNATION' && input.notice === 'missed' && lines.length) {
    discount = salary;
    lines.push({code: 'NOTICE_DISCOUNT', label: 'Aviso-prévio não cumprido', detail: '30 dias (CLT, art. 487)', amountCents: asCents(salary), kind: 'deduction'});
  }
  const gross = lines.filter(l => l.kind === 'earning').reduce((sum, l) => sum + BigInt(l.amountCents), 0n);
  let net: string | null = null, fgts: bigint | null = null;
  if (pack && taxed.length) {
    try {
      const result = settleLines({employeeId: 'preview', dependentCount: input.dependents, otherDeductionsCents: asCents(discount)}, pack, taxed);
      lines.push({code: 'INSS', label: 'INSS', detail: 'estimado', amountCents: result.socialSecurityCents, kind: 'deduction'},
        {code: 'IRRF', label: 'Imposto de renda', detail: 'estimado', amountCents: result.incomeTaxCents, kind: 'deduction'});
      net = result.netCents; fgts = BigInt(result.fgtsEmployerChargeCents);
    } catch { missing.push('INSS, imposto de renda e valor líquido: os descontos precisam ser revistos pelo escritório.'); }
  } else if (taxed.length) missing.push('INSS, imposto de renda e valor líquido: não há tabela de folha ativa para esta data.');
  const rate = full || reason === 'TERM_EARLY_COMPANY' ? 4000 : deal ? 2000 : 0;
  let fine: string | null = null;
  if (rate && taxed.length) {
    if (input.fgtsBalanceCents === undefined) missing.push(`Multa de ${rate / 100}% do FGTS: falta o saldo do FGTS para fins rescisórios.`);
    else if (fgts === null) missing.push(`Multa de ${rate / 100}% do FGTS: falta calcular o FGTS desta rescisão.`);
    else fine = asCents(mulBps(BigInt(input.fgtsBalanceCents) + fgts, rate));
  }
  missing.push('Adiantamento de 13º, faltas, horas extras do mês, empréstimos, pensão e regras da convenção coletiva.');
  if (!input.averageCents) missing.push('Média de horas extras e comissões, se houver.');
  const payBy = addDays(end, 10);
  checks.push(info('PAY', `O pagamento e os documentos devem ser entregues até ${br(payBy)} (CLT, art. 477).`));
  return {checks, lines, grossCents: asCents(gross), netCents: net, fgtsFineCents: fine, noticeDays: full || deal ? noticeDays : null, projectedDate: projected, payBy, missing};
}
