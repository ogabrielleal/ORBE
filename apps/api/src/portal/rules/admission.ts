import { z } from 'zod';
import { isCpf } from '../../ai/guard.js';
import { addDays, addMonths, block, completedYears, daysBetween, info, isDate, warn, type Check } from './common.js';

const word = (max: number) => z.string().trim().max(max).optional();
const day = z.string().refine(v => v === '' || isDate(v), 'Data inválida.').optional();
const cents = z.string().regex(/^\d{0,12}$/).optional();
const digits = (max: number) => z.string().regex(/^[\d.\-/() ]*$/).max(max).optional();
const oneOf = (values: string[]) => z.enum(['', ...values]).optional();
/** Codes of the eSocial S-1.3 layout. A draft may be incomplete; what is missing is listed by the check. */
export const candidateSchema = z.object({
  cpf: digits(14), name: word(140), socialName: word(140), birthDate: day, sex: oneOf(['M', 'F']), race: oneOf(['1', '2', '3', '4', '5']),
  education: oneOf(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']), maritalStatus: oneOf(['1', '2', '3', '4', '5']),
  nationality: z.string().regex(/^\d{0,3}$/).optional(), birthCountry: z.string().regex(/^\d{0,3}$/).optional(), phone: digits(20), email: word(160),
  zip: digits(10), street: word(120), number: word(10), complement: word(60), district: word(90), cityCode: z.string().regex(/^\d{0,7}$/).optional(), state: z.string().regex(/^[A-Z]{0,2}$/).optional(),
  disability: oneOf(['none', 'physical', 'visual', 'hearing', 'mental', 'intellectual', 'rehabilitated']), immigrantTime: oneOf(['1', '2']), immigrantCondition: oneOf(['1', '2', '3', '4', '5', '6', '7']),
  dependents: z.array(z.object({name: z.string().trim().min(2).max(140), birthDate: z.string().refine(isDate, 'Data inválida.'), cpf: digits(14),
    relation: z.enum(['01', '02', '03', '04', '06', '07', '09', '10', '11', '12', '99']), incomeTax: z.boolean(), familyAllowance: z.boolean()}).strict()).max(20).optional()
}).strict();
export const admissionSchema = z.object({
  mode: z.enum(['full', 'urgent']), person: candidateSchema,
  contract: z.object({startDate: day, role: word(120), cbo: z.string().regex(/^\d{0,6}$/).optional(), category: z.string().regex(/^\d{0,3}$/).optional(), salaryCents: cents,
    salaryUnit: oneOf(['1', '2', '3', '4', '5', '6', '7']), type: oneOf(['1', '2', '3']), experience: z.boolean().optional(), endDate: day, earlyClause: z.boolean().optional(), reason: word(300),
    remote: z.boolean().optional(), union: digits(20)}).strict(),
  schedule: z.object({regime: oneOf(['1', '2', '3', '4']), weeklyHours: z.string().regex(/^\d{0,3}([.,]\d{1,2})?$/).optional(), kind: oneOf(['2', '3', '4', '5', '6', '7', '9']), partTime: oneOf(['0', '1', '2', '3']),
    night: z.boolean().optional(), description: word(500)}).strict(),
  transport: z.object({wants: z.enum(['', 'yes', 'no']).optional(), tickets: z.string().regex(/^\d{0,2}$/).optional(), fareCents: cents, route: word(300)}).strict(),
  benefits: z.array(z.string().uuid()).max(30), examDate: day, justification: word(1000)
}).strict();
export type Admission = z.output<typeof admissionSchema>;

/** Values already published. A year without a value is reported, never estimated. */
const minimumWage: Record<string, bigint> = {'2027': 174300n};
const plain = (value?: string) => (value ?? '').replace(/\D/g, '');

export function checkAdmission(input: Admission, today: string, documents: string[] = []): {checks: Check[]; missing: string[]} {
  const checks: Check[] = [], missing: string[] = [], {person: p, contract: c, schedule: s, transport: t} = input;
  const need = (value: unknown, label: string) => { if (value === undefined || value === '') missing.push(label); };
  need(p.cpf, 'CPF'); need(p.name, 'Nome completo'); need(p.birthDate, 'Data de nascimento'); need(c.startDate, 'Data de início'); need(c.category, 'Categoria do trabalhador');
  need(c.cbo, 'CBO'); need(c.role, 'Cargo'); need(c.salaryCents, 'Salário'); need(c.salaryUnit, 'Forma de pagamento'); need(c.type, 'Tipo de contrato');
  if (c.type === '2') need(c.endDate, 'Data de término');
  const later: string[] = [], ask = (value: unknown, label: string) => { if (value === undefined || value === '') later.push(label); };
  ask(p.sex, 'Sexo'); ask(p.race, 'Raça ou cor'); ask(p.education, 'Escolaridade'); ask(p.nationality, 'Nacionalidade'); ask(p.birthCountry, 'País de nascimento');
  ask(p.zip, 'CEP'); ask(p.street, 'Endereço'); ask(p.number, 'Número'); ask(p.cityCode, 'Município'); ask(p.state, 'UF');
  ask(s.regime, 'Regime de jornada'); ask(s.description, 'Descrição do horário'); ask(c.union, 'CNPJ do sindicato');
  if (s.regime === '1') { ask(s.weeklyHours, 'Horas semanais'); ask(s.kind, 'Tipo de jornada'); ask(s.partTime, 'Tempo parcial'); }
  if (c.type === '2') ask(c.reason, 'Motivo do prazo determinado');
  if (p.nationality && p.nationality !== '105') ask(p.immigrantCondition, 'Condição do trabalhador estrangeiro');
  ask(t.wants, 'Opção pelo vale-transporte');
  if (input.mode === 'full') missing.push(...later);
  else if (later.length) checks.push(info('LATER', `Depois da admissão urgente ainda faltam ${later.length} dados: ${later.join(', ')}. O registro completo vence no dia 15 do mês seguinte.`));
  if (missing.length) checks.push(block('MISSING', 'Preencha: ' + missing.join(', ') + '.'));

  if (p.cpf && !isCpf(p.cpf)) checks.push(block('CPF', 'O CPF informado não é válido.'));
  if (c.cbo && !/^\d{6}$/.test(c.cbo)) checks.push(block('CBO', 'O CBO tem 6 dígitos.'));
  if (p.cityCode && !/^\d{7}$/.test(p.cityCode)) checks.push(block('CITY', 'Escolha o município na lista.'));
  if (c.union && plain(c.union).length !== 14) checks.push(block('UNION', 'O CNPJ do sindicato tem 14 dígitos.'));
  if ((p.dependents ?? []).some(d => d.cpf && !isCpf(d.cpf))) checks.push(block('DEPENDENT_CPF', 'O CPF de um dependente não é válido.'));
  if (p.birthDate && c.startDate) {
    const age = completedYears(p.birthDate, c.startDate);
    if (p.birthDate >= c.startDate || age > 100) checks.push(block('BIRTH', 'Confira a data de nascimento.'));
    else if (age < 14) checks.push(block('AGE', 'Trabalho proibido para menores de 14 anos (CLT, art. 403).'));
    else if (age < 16 && c.category !== '103') checks.push(block('AGE', 'Menores de 16 anos só podem ser contratados como aprendizes (CLT, art. 403).'));
    else if (age < 18) {
      checks.push(warn('MINOR', 'Menor de 18 anos: não pode trabalhar à noite nem em local perigoso ou insalubre, e o responsável legal assina junto.'));
      if (s.night) checks.push(block('NIGHT', 'Menor de 18 anos não pode ter trabalho noturno (CLT, art. 404).'));
    }
  }
  if (c.startDate) {
    if (c.startDate < today) checks.push(warn('PAST', 'A data de início já passou. O registro deve ser feito antes do começo do trabalho; pode haver multa.'));
    else if (c.startDate === today) checks.push(warn('TODAY', 'O registro no eSocial deve ser enviado até a véspera do início.'));
    if (!input.examDate && !documents.includes('MEDICAL_EXAM')) checks.push(warn('EXAM', 'Falta o exame admissional, exigido antes do início do trabalho (CLT, art. 168).'));
    else if (input.examDate && input.examDate > c.startDate) checks.push(block('EXAM', 'O exame admissional deve ser anterior ao início.'));
  }
  if (c.type === '2' && c.startDate && c.endDate) {
    const length = daysBetween(c.startDate, c.endDate) + 1;
    if (length < 1) checks.push(block('END', 'O término deve ser depois do início.'));
    else if (c.experience && length > 90) checks.push(block('EXPERIENCE', `O contrato de experiência tem ${length} dias; o limite é 90 (CLT, art. 445).`));
    else if (!c.experience && c.endDate > addDays(addMonths(c.startDate, 24), -1)) checks.push(block('TERM', 'O prazo determinado passa de 2 anos (CLT, art. 445).'));
  }
  if (c.salaryCents && c.startDate) {
    const minimum = minimumWage[c.startDate.slice(0, 4)], salary = BigInt(c.salaryCents);
    if (salary === 0n) checks.push(block('SALARY', 'Informe o salário.'));
    else if (minimum && c.salaryUnit === '5' && salary < minimum) checks.push(warn('SALARY', 'O salário mensal está abaixo do mínimo nacional. Só é possível em jornada reduzida.'));
    checks.push(info('FLOOR', 'O piso da convenção coletiva não é conferido automaticamente. O escritório confere na análise.'));
  }
  if (Number((s.weeklyHours ?? '').replace(',', '.')) > 44) checks.push(warn('HOURS', 'A jornada semanal passa de 44 horas.'));
  if (t.wants === 'yes' && (!t.tickets || !t.fareCents)) checks.push(warn('TRANSPORT', 'Informe as passagens por dia e a tarifa para calcular o vale-transporte.'));
  return {checks, missing};
}
