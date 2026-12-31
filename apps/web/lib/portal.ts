import type { Choice } from './choices.ts';

export type Sector = 'GENERAL' | 'FISCAL' | 'ACCOUNTING' | 'PAYROLL' | 'CORPORATE';
export type Kind = 'GENERAL' | 'ADMISSION' | 'VACATION' | 'TERMINATION' | 'ENTRIES' | 'TIMESHEET' | 'ABSENCE' | 'CHANGE';
export type Company = {id: string; name: string; cnpj: string; city: string | null; state: string | null; regime: string; sectors: Sector[]; canWrite: boolean; owner: boolean};
export type Check = {level: 'block' | 'warn' | 'info'; code: string; text: string};
export type Employee = {id: string; code: string; name: string; admission: string; status: string; salaryCents: string; category: string | null;
  vacation: {days: number; limit: string | null; from: string | null; firstOn: string; historyUnknown: boolean}; leave: {type: string; startsOn: string; endsOn: string} | null};
export type PortalFile = {id: string; documentId: string; sector: Sector; competence: string | null; kind: string; title: string; direction: string | null; origin: string; dueOn: string | null; needs: string; warning: string | null;
  publishedAt: string | null; createdAt: string; mediaType: string; fileName: string; byteSize: string; done: {action: string; at: string; by: string | null} | null; viewed: boolean};
export type Note = {id: string; fileId: string | null; documentId: string | null; kind: string; number: string | null; series: string | null; issuedOn: string | null; amountCents: string | null; accessKey: string | null; counterpart: string | null; direction: string | null; origin: string; warning: string | null};
export type RequestRow = {id: string; code: string; kind: Kind; sector: Sector; competence: string | null; status: string; subject: string; createdAt: string; updatedAt: string; sentAt: string | null};
export type Attached = {id: string; kind: string; fileName?: string; mediaType?: string};
export type RequestDetail = {id: string; code: string; kind: Kind; sector: Sector; establishmentId: string; employeeId: string | null; competence: string | null; status: string; revision: number; subject: string; company: string; canWrite: boolean;
  data: Record<string, any>; checks: Check[]; details: Record<string, any>; result: Record<string, any>; events: {status: string; message: string | null; fromClient: boolean; createdAt: string}[]; documents: Attached[]; names?: Record<string, string>};

export const sectorNames: Record<Sector, string> = {GENERAL: 'Geral', FISCAL: 'Fiscal', ACCOUNTING: 'Contábil', PAYROLL: 'Pessoal', CORPORATE: 'Societário'};
export const kindNames: Record<Kind, string> = {GENERAL: 'Outro pedido', ADMISSION: 'Admissão', VACATION: 'Férias', TERMINATION: 'Rescisão', ENTRIES: 'Lançamentos da folha', TIMESHEET: 'Ponto', ABSENCE: 'Afastamento', CHANGE: 'Alteração de contrato'};
export const kindHints: Record<Kind, string> = {ADMISSION: 'Cadastre quem vai começar', VACATION: 'Peça férias de um funcionário', TERMINATION: 'Veja a prévia e peça o desligamento', ENTRIES: 'Horas extras, faltas e descontos',
  TIMESHEET: 'Importe ou digite os horários', ABSENCE: 'Atestado, licença e outros', CHANGE: 'Salário, cargo ou horário', GENERAL: 'Dúvida ou solicitação geral'};
export const statusNames: Record<string, string> = {draft: 'Rascunho', sent: 'Enviada', review: 'Em análise', information: 'Falta informação', approved: 'Aprovada', rejected: 'Recusada', cancelled: 'Cancelada'};
export const fileKinds: Record<string, string> = {PAYSLIP: 'Holerite', PAYROLL_SUMMARY: 'Resumo da folha', TAX_GUIDE: 'Guia', TAX_SUMMARY: 'Resumo dos impostos', TRIAL_BALANCE: 'Balancete', STATEMENT: 'Demonstração contábil', BANK_STATEMENT: 'Extrato bancário',
  RECEIPT: 'Comprovante', CONTRACT: 'Contrato', CERTIFICATE: 'Certidão', NFE: 'NF-e', NFCE: 'NFC-e', NFSE: 'NFS-e', CTE: 'CT-e', EVENT: 'Evento de nota', UNREADABLE: 'XML não reconhecido', OTHER: 'Outros'};
export const uploadKinds = ['RECEIPT', 'BANK_STATEMENT', 'CONTRACT', 'CERTIFICATE', 'PAYSLIP', 'TAX_GUIDE', 'STATEMENT', 'OTHER'] as const;
export const attachmentNames: Record<string, string> = {IDENTITY: 'Documento com foto', ADDRESS: 'Comprovante de endereço', MEDICAL_EXAM: 'Exame admissional (só a conclusão de aptidão)', DEPENDENT: 'Certidão dos dependentes', SCHOOL: 'Comprovante de escolaridade',
  MEDICAL_CERTIFICATE: 'Atestado', RESIGNATION: 'Carta de demissão ou aviso', FGTS_STATEMENT: 'Extrato do FGTS', TIME_FILE: 'Arquivo de ponto', OTHER: 'Outro documento'};
export const attachmentsFor: Record<Kind, string[]> = {ADMISSION: ['IDENTITY', 'ADDRESS', 'MEDICAL_EXAM', 'DEPENDENT', 'SCHOOL', 'OTHER'], VACATION: ['OTHER'], TERMINATION: ['RESIGNATION', 'FGTS_STATEMENT', 'OTHER'], ENTRIES: ['OTHER'],
  TIMESHEET: ['OTHER'], ABSENCE: ['MEDICAL_CERTIFICATE', 'OTHER'], CHANGE: ['OTHER'], GENERAL: ['OTHER']};
export const directionNames: Record<string, string> = {IN: 'Entrada', OUT: 'Saída', PROVIDED: 'Serviço prestado', TAKEN: 'Serviço tomado'};
export const profileNames: Record<string, string> = {owner: 'Responsável da empresa', hr: 'Pessoal', finance: 'Financeiro e fiscal', viewer: 'Consulta'};
export const answerNames: Record<string, string> = {read: 'Leitura confirmada', approved: 'Aprovado', contested: 'Correção pedida', signed: 'Assinado'};
export const needNames: Record<string, string> = {none: 'Só consulta', read: 'Confirmar leitura', approve: 'Aprovar', sign: 'Assinar'};
export const calendarKinds: Record<string, string> = {PAYMENT: 'Pagamento', DEADLINE: 'Prazo', VACATION: 'Férias', VACATION_LIMIT: 'Limite de férias', CONTRACT_END: 'Fim de contrato', HOLIDAY: 'Feriado', EVENT: 'Evento'};

const list = (rows: Record<string, string>): Choice[] => Object.entries(rows).map(([value, text]) => ({value, text}));
/** Options of the eSocial layout S-1.3. */
export const codes = {
  sex: list({F: 'Feminino', M: 'Masculino'}),
  race: list({'1': 'Branca', '2': 'Preta', '3': 'Parda', '4': 'Amarela', '5': 'Indígena'}),
  marital: list({'1': 'Solteiro(a)', '2': 'Casado(a)', '3': 'Divorciado(a)', '4': 'Separado(a)', '5': 'Viúvo(a)'}),
  education: list({'01': 'Sem escolaridade', '02': 'Até o 5º ano incompleto', '03': '5º ano completo', '04': 'Do 6º ao 9º ano incompleto', '05': 'Fundamental completo', '06': 'Médio incompleto', '07': 'Médio completo',
    '08': 'Superior incompleto', '09': 'Superior completo', '10': 'Pós-graduação', '11': 'Mestrado', '12': 'Doutorado'}),
  disability: list({none: 'Não tem', physical: 'Física', visual: 'Visual', hearing: 'Auditiva', mental: 'Mental', intellectual: 'Intelectual', rehabilitated: 'Reabilitado(a) do INSS'}),
  immigrantTime: list({'1': 'Prazo indeterminado', '2': 'Prazo determinado'}),
  immigrantCondition: list({'1': 'Refugiado(a)', '2': 'Solicitante de refúgio', '3': 'Reunião familiar', '4': 'Acordo de residência do Mercosul', '5': 'Dependente de agente diplomático', '6': 'Tratado Brasil-Portugal', '7': 'Outra condição'}),
  category: list({'101': 'Empregado(a) em geral', '103': 'Aprendiz', '111': 'Contrato intermitente', '105': 'Prazo determinado da Lei 9.601', '106': 'Trabalho temporário', '102': 'Trabalhador(a) rural'}).map(c => ({...c, hint: c.value})),
  salaryUnit: list({'5': 'Por mês', '1': 'Por hora', '2': 'Por dia', '3': 'Por semana', '4': 'Por quinzena', '6': 'Por tarefa', '7': 'Não se aplica'}),
  contract: list({'1': 'Prazo indeterminado', '2': 'Prazo determinado, com data de término', '3': 'Prazo ligado a um fato'}),
  regime: list({'1': 'Com controle de horário', '2': 'Atividade externa sem controle', '3': 'Cargo de gestão', '4': 'Teletrabalho por produção ou tarefa'}),
  journey: list({'4': 'Horário fixo, folga fixa no domingo', '5': 'Horário fixo, folga fixa em outro dia', '6': 'Folga fixa em outro dia, com domingo periódico', '3': 'Horário fixo, folga variável', '2': 'Escala 12x36', '7': 'Turno de revezamento', '9': 'Outra'}),
  partTime: list({'0': 'Não é tempo parcial', '1': 'Até 25 horas por semana', '2': 'Até 30 horas por semana', '3': 'Até 26 horas por semana'}),
  relation: list({'01': 'Cônjuge', '02': 'Companheiro(a)', '03': 'Filho(a) ou enteado(a)', '04': 'Filho(a) ou enteado(a) na faculdade', '06': 'Irmão, neto ou bisneto com guarda', '07': 'Irmão, neto ou bisneto na faculdade', '09': 'Pais, avós ou bisavós',
    '10': 'Menor com guarda judicial', '11': 'Pessoa incapaz com tutela', '12': 'Ex-cônjuge', '99': 'Outro'}),
  country: list({'105': 'Brasil'})
};
export const reasonNames: Record<string, string> = {NO_CAUSE: 'Demissão sem justa causa', RESIGNATION: 'Pedido de demissão', AGREEMENT: 'Acordo entre as partes', TERM_END: 'Fim do contrato por prazo', TERM_EARLY_COMPANY: 'Empresa encerra o contrato antes do prazo',
  TERM_EARLY_EMPLOYEE: 'Funcionário encerra o contrato antes do prazo', CAUSE: 'Demissão por justa causa', DEATH: 'Falecimento'};
/** Only the kinds of notice that make sense for each reason. */
export const noticesFor = (reason: string): Choice[] => reason === 'NO_CAUSE' || reason === 'AGREEMENT' ? list({paid: 'Indenizado, sai agora', worked: 'Trabalhado'})
  : reason === 'RESIGNATION' ? list({worked: 'Trabalhado', missed: 'Não vai cumprir', waived: 'Empresa dispensou'}) : list({waived: 'Não se aplica'});
export const entryNames: Record<string, {label: string; unit: 'hours' | 'days' | 'money'}> = {OVERTIME_50: {label: 'Hora extra 50%', unit: 'hours'}, OVERTIME_100: {label: 'Hora extra 100%', unit: 'hours'}, NIGHT: {label: 'Adicional noturno', unit: 'hours'}, COMMISSION: {label: 'Comissão', unit: 'money'},
  BONUS: {label: 'Prêmio ou gratificação', unit: 'money'}, REFUND: {label: 'Reembolso', unit: 'money'}, OTHER_EARNING: {label: 'Outro provento', unit: 'money'}, ABSENCE: {label: 'Falta', unit: 'days'}, LATE: {label: 'Atraso', unit: 'hours'}, ADVANCE: {label: 'Adiantamento', unit: 'money'},
  VOUCHER: {label: 'Vale', unit: 'money'}, LOAN: {label: 'Empréstimo', unit: 'money'}, ALIMONY: {label: 'Pensão alimentícia', unit: 'money'}, HEALTH_PLAN: {label: 'Plano de saúde', unit: 'money'}, COPAY: {label: 'Coparticipação', unit: 'money'}, OTHER_DEDUCTION: {label: 'Outro desconto', unit: 'money'}};
export const leaveNames: Record<string, string> = {SICK_LEAVE: 'Doença ou acidente', MATERNITY: 'Licença-maternidade', PATERNITY: 'Licença-paternidade', UNPAID: 'Licença sem remuneração', OTHER: 'Outro motivo', VACATION: 'Férias'};
export const changeNames: Record<string, string> = {SALARY: 'Salário', ROLE: 'Cargo ou função', SCHEDULE: 'Horário de trabalho', WORKPLACE: 'Local de trabalho', EXPERIENCE: 'Prorrogar a experiência', PERSONAL: 'Dados pessoais'};
export const benefitNames: Record<string, string> = {TRANSPORT: 'Vale-transporte', MEAL: 'Vale-refeição', FOOD: 'Vale-alimentação', HEALTH: 'Plano de saúde', DENTAL: 'Plano odontológico', LIFE: 'Seguro de vida', CHILDCARE: 'Auxílio-creche', OTHER: 'Outro'};
export const weekdays = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
export const choices = list;

export const day = (value?: string | null) => value ? value.slice(0, 10).split('-').reverse().join('/') : '—';
export const period = (value?: string | null) => value ? value.slice(0, 7).split('-').reverse().join('/') : '—';
export const longMonth = (value: string) => `${monthNames[Number(value.slice(5, 7)) - 1]} de ${value.slice(0, 4)}`;
export const moment = (value: string) => new Date(value).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'});
export const isDay = (value: unknown): value is string => typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'));
export const shiftDay = (value: string, days: number) => new Date(Date.parse(value + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
export const shiftMonth = (value: string, months: number) => { const at = Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1 + months; return `${Math.floor(at / 12)}-${String(at % 12 + 1).padStart(2, '0')}`; };
export const lastDay = (month: string) => shiftDay(shiftMonth(month, 1) + '-01', -1);
export const taxId = (value?: string | null) => (value ?? '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

/** "1.234,5" → "123450". Empty when the text is not an amount, so a typing mistake never becomes zero. */
export function cents(text: string): string {
  const value = text.trim().replace(/^R\$\s*/, '');
  const match = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(value) ?? /^(\d+)\.(\d{1,2})$/.exec(value);
  return match ? String(BigInt(match[1]!.replaceAll('.', '')) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'))) : '';
}
export function amount(value: string | null | undefined): string {
  if (!value || !/^-?\d+$/.test(value)) return '';
  const digits = value.replace('-', '').padStart(3, '0');
  return (value.startsWith('-') ? '-' : '') + digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, '.') + ',' + digits.slice(-2);
}
export const reais = (value: string | null | undefined) => amount(value) ? 'R$ ' + amount(value) : '—';
/** Hours typed as 2:30 or 2,5 become thousandths. Zero means that it could not be read. */
export function hoursMilli(text: string): number {
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(text.trim());
  if (clock) return Number(clock[1]) * 1000 + Math.round(Number(clock[2]) * 1000 / 60);
  const plain = /^(\d{1,4})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  return plain ? Number(plain[1]) * 1000 + Number((plain[2] ?? '').padEnd(3, '0')) : 0;
}
export const milliHours = (value: number) => { const minutes = Math.round(value * 60 / 1000); return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`; };
export const milliText = (value: number) => String(value / 1000).replace('.', ',');
export const minutesText = (value: number) => `${Math.floor(value / 60)}h${String(value % 60).padStart(2, '0')}`;
/** "8 12 13:30 17h05" → horários do dia. Null when a piece is not a time. */
export function clockTimes(text: string): string[] | null {
  const parts = text.trim().split(/[\s;,]+/).filter(Boolean), times = parts.map(part => { const m = /^([01]?\d|2[0-3])(?:[:hH]([0-5]\d)?)?$/.exec(part); return m ? `${m[1]!.padStart(2, '0')}:${m[2] ?? '00'}` : ''; });
  return times.includes('') || times.length > 12 ? null : times;
}

export type Folder = {key: string; label: string; count: number; folders: Folder[]};
const folderKey = (file: PortalFile) => [file.sector, file.competence ?? '', file.direction && file.sector === 'FISCAL' ? file.kind + ':' + file.direction : file.kind];
/** Setor / Competência / Tipo, built from the classification of each file. Nothing is moved or copied. */
export function folders(files: readonly PortalFile[]): Folder[] {
  const root: Folder[] = [], order = Object.keys(sectorNames);
  for (const file of files) {
    let level = root, path = '';
    folderKey(file).forEach((part, depth) => {
      path += '/' + part;
      let found = level.find(f => f.key === path);
      if (!found) level.push(found = {key: path, label: depth === 0 ? sectorNames[part as Sector] : depth === 1 ? part ? longMonth(part) : 'Sem competência' : kindLabel(file), count: 0, folders: []});
      found.count++; level = found.folders;
    });
  }
  root.sort((a, b) => order.indexOf(a.key.slice(1)) - order.indexOf(b.key.slice(1)));
  for (const sector of root) { sector.folders.sort((a, b) => a.key < b.key ? 1 : -1); for (const month of sector.folders) month.folders.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')); }
  return root;
}
export const kindLabel = (file: Pick<PortalFile, 'kind' | 'direction'>) => (fileKinds[file.kind] ?? file.kind) + (file.direction ? ' · ' + (directionNames[file.direction] ?? '') : '');
export const inFolder = (file: PortalFile, key: string) => !key || ('/' + folderKey(file).join('/') + '/').startsWith(key + '/');

export type Mark = {date: string; kind: string; sector: Sector; title: string; detail?: string; view?: string; id?: string};
/** Six weeks at most, from Sunday to Saturday. */
export function monthGrid(month: string): string[] {
  const first = month + '-01', start = shiftDay(first, -new Date(first + 'T00:00:00Z').getUTCDay()), weeks = Math.ceil((new Date(first + 'T00:00:00Z').getUTCDay() + Number(lastDay(month).slice(8))) / 7);
  return Array.from({length: weeks * 7}, (_, i) => shiftDay(start, i));
}
