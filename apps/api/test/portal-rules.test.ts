import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { admissionSchema, checkAdmission } from '../src/portal/rules/admission.js';
import { nationalHolidays } from '../src/portal/rules/common.js';
import { checkEntries } from '../src/portal/rules/entries.js';
import { classifyInvoice } from '../src/portal/rules/invoices.js';
import { previewTermination, thirteenthMonths, vacationMonths } from '../src/portal/rules/termination.js';
import { groupDays, officialFormat, readAej, readAfd, readTable, shape, suggestMapping, totals, worked } from '../src/portal/rules/timesheet.js';
import { checkVacation, openPeriods, vacationPeriods } from '../src/portal/rules/vacation.js';
import { columnPrompt } from '../src/portal/portal-requests.service.js';
import { reais, reportPdf } from '../src/portal/pdf.js';
import { readCsv, readXlsx } from '../src/portal/table-file.js';
import { xmlFiles, zipLimits, ZipProblem } from '../src/portal/zip-file.js';
import { builtInMail } from '../src/technology/mail-templates.js';
import { escapeHtml, renderTemplate } from '../src/technology/notification-worker.service.js';

const codes = (checks: {level: string; code: string}[], level: string) => checks.filter(c => c.level === level).map(c => c.code);
const cpf = '529.982.247-25';

test('admissão: urgente pede o mínimo e completa pede o registro inteiro', () => {
  const base = {mode: 'urgent', person: {cpf, name: 'Pessoa Fictícia', birthDate: '1995-04-10'}, contract: {startDate: '2027-02-01', role: 'Auxiliar', cbo: '411005', category: '101', salaryCents: '250000', salaryUnit: '5', type: '1'},
    schedule: {}, transport: {}, benefits: [], examDate: '2027-01-28'};
  const urgent = checkAdmission(admissionSchema.parse(base), '2027-01-20');
  assert.deepEqual(codes(urgent.checks, 'block'), []); assert.ok(codes(urgent.checks, 'info').includes('LATER'));
  const full = checkAdmission(admissionSchema.parse({...base, mode: 'full'}), '2027-01-20');
  assert.deepEqual(codes(full.checks, 'block'), ['MISSING']); assert.ok(full.missing.includes('Raça ou cor'));
  const late = checkAdmission(admissionSchema.parse(base), '2027-02-01');
  assert.ok(codes(late.checks, 'warn').includes('TODAY'));
});
test('admissão: idade, experiência, CPF e salário', () => {
  const make = (person: object, contract: object) => checkAdmission(admissionSchema.parse({mode: 'urgent', person: {cpf, name: 'Pessoa Fictícia', birthDate: '1995-04-10', ...person},
    contract: {startDate: '2027-02-01', role: 'Auxiliar', cbo: '411005', category: '101', salaryCents: '250000', salaryUnit: '5', type: '1', ...contract}, schedule: {}, transport: {}, benefits: [], examDate: '2027-01-28'}), '2027-01-20').checks;
  assert.ok(codes(make({birthDate: '2012-05-01'}, {}), 'block').includes('AGE'));
  assert.ok(codes(make({birthDate: '2011-06-01'}, {}), 'block').includes('AGE'));
  assert.deepEqual(codes(make({birthDate: '2011-06-01'}, {category: '103'}), 'block'), []);
  assert.ok(codes(make({cpf: '111.111.111-11'}, {}), 'block').includes('CPF'));
  assert.ok(codes(make({}, {type: '2', experience: true, endDate: '2027-05-02'}), 'block').includes('EXPERIENCE'));
  assert.deepEqual(codes(make({}, {type: '2', experience: true, endDate: '2027-05-01'}), 'block'), []);
  assert.ok(codes(make({}, {salaryCents: '100000'}), 'warn').includes('SALARY'));
});

const vacation = {startDate: '2027-03-15', days: 30, sellDays: 0, advance13: false, splitConsent: false, absences: 0, restDay: 0};
const facts = {admission: '2025-06-02', status: 'active', today: '2027-01-10', taken: [], leaves: []};
test('férias: 12 meses, saldo, venda e divisão', () => {
  assert.deepEqual(codes(checkVacation(vacation, facts).checks, 'block'), []);
  assert.deepEqual(codes(checkVacation(vacation, {...facts, admission: '2026-04-01'}).checks, 'block'), ['TWELVE_MONTHS']);
  assert.ok(codes(checkVacation({...vacation, absences: 6}, facts).checks, 'block').includes('BALANCE'));
  assert.deepEqual(codes(checkVacation({...vacation, days: 20, sellDays: 10}, facts).checks, 'block'), []);
  assert.ok(codes(checkVacation({...vacation, days: 15}, facts).checks, 'block').includes('CONSENT'));
  assert.deepEqual(codes(checkVacation({...vacation, days: 15, splitConsent: true}, facts).checks, 'block'), []);
  assert.ok(codes(checkVacation({...vacation, days: 10, splitConsent: true}, {...facts, taken: [{startsOn: '2026-08-03', days: 12}]}).checks, 'block').includes('REST') === false);
  assert.ok(codes(checkVacation({...vacation, days: 27, splitConsent: true}, facts).checks, 'block').includes('REST'));
});
test('férias: início antes de feriado ou descanso, aviso e prazo em dobro', () => {
  assert.ok(codes(checkVacation({...vacation, startDate: '2027-03-19'}, facts).checks, 'block').includes('START'));
  assert.ok(codes(checkVacation({...vacation, startDate: '2027-04-20'}, facts).checks, 'block').includes('START'));
  assert.ok(codes(checkVacation({...vacation, startDate: '2027-01-18'}, facts).checks, 'warn').includes('NOTICE'));
  assert.ok(codes(checkVacation({...vacation, startDate: '2027-05-17'}, facts).checks, 'warn').includes('DOUBLE'));
  assert.ok(codes(checkVacation(vacation, {...facts, leaves: [{startsOn: '2027-04-10', endsOn: '2027-04-12'}]}).checks, 'block').includes('OVERLAP'));
});
test('férias: contrato antigo sem registro não vira tudo vencido', () => {
  const {list, unknown} = openPeriods(vacationPeriods('2018-03-01', '2027-01-10', []), []);
  assert.equal(unknown, true); assert.equal(list.length, 1); assert.equal(list[0]!.from, '2025-03-01');
});

test('rescisão: avos, aviso, multa e o que falta', () => {
  assert.equal(thirteenthMonths('2027-01-01', '2027-03-14'), 2); assert.equal(thirteenthMonths('2027-01-18', '2027-03-15'), 2);
  assert.equal(vacationMonths('2025-06-02', '2027-01-16'), 8); assert.equal(vacationMonths('2025-06-02', '2027-01-15'), 7);
  const input = {reason: 'NO_CAUSE' as const, date: '2027-01-15', notice: 'paid' as const, overdueDays: 0, dependents: 0, impediment: 'no' as const};
  const result = previewTermination(input, {admission: '2025-06-02', salaryCents: 300000n, today: '2027-01-10'});
  const line = (code: string) => result.lines.find(l => l.code === code)?.amountCents;
  // 33 days of notice: 30 plus 3 for one full year.
  assert.equal(result.noticeDays, 33); assert.equal(line('SALARY'), '150000'); assert.equal(line('NOTICE'), '330000');
  assert.equal(result.projectedDate, '2027-02-17'); assert.equal(line('THIRTEENTH'), '50000');
  assert.equal(result.netCents, null); assert.equal(result.fgtsFineCents, null); assert.ok(result.missing.some(m => m.includes('saldo do FGTS')));
  assert.equal(result.payBy, '2027-01-25');
  const turn = previewTermination({...input, date: '2026-12-31'}, {admission: '2025-06-02', salaryCents: 300000n, today: '2026-12-30'});
  assert.deepEqual(turn.lines.filter(l => l.code === 'THIRTEENTH').map(l => [l.label, l.detail, l.amountCents]), [['13º de 2026', '12/12', '300000'], ['13º de 2027', '1/12', '25000']]);
  const cause = previewTermination({...input, reason: 'CAUSE', notice: 'waived', overdueDays: 30}, {admission: '2025-06-02', salaryCents: 300000n, today: '2027-01-10'});
  assert.deepEqual(cause.lines.map(l => l.code), ['SALARY', 'OVERDUE']); assert.equal(cause.lines[1]!.amountCents, '400000');
  assert.ok(codes(previewTermination({...input, impediment: 'yes'}, {admission: '2025-06-02', salaryCents: 300000n, today: '2027-01-10'}).checks, 'block').includes('STABILITY'));
});

test('lançamentos: repetição, limite e mês fechado', () => {
  const id = '11111111-1111-4111-8111-111111111111', check = (items: object[], extra = {}) => checkEntries({items} as never, {known: new Set([id]), closed: false, late: false, ...extra});
  assert.deepEqual(check([{employeeId: id, type: 'BONUS', value: 10000}]), []);
  assert.deepEqual(codes(check([{employeeId: id, type: 'OVERTIME_50', value: 70_000}, {employeeId: id, type: 'OVERTIME_50', value: 1000}]), 'warn'), ['OVERTIME', 'REPEATED']);
  assert.deepEqual(codes(check([{employeeId: 'x', type: 'BONUS', value: 1}], {closed: true}), 'block'), ['CLOSED', 'EMPLOYEE']);
});

test('ponto: AFD e AEJ', () => {
  const afd = ['0000000001' + '1'.padEnd(20), '0000000013' + '2027-01-04T08:00:00-0300' + '052998224725' + 'ABCD', '0000000023' + '2027-01-04T12:01:00-0300' + '052998224725' + 'ABCD', '9999999990'].join('\r\n');
  assert.equal(officialFormat(afd), 'AFD');
  assert.deepEqual(readAfd(afd).punches.map(p => [p.person, p.date, p.time]), [['52998224725', '2027-01-04', '08:00'], ['52998224725', '2027-01-04', '12:01']]);
  const aej = ['01|1|11222333000181|', '03|1|52998224725|Pessoa Fictícia', '05|1|2027-01-04T08:00:00-0300|1|E|001|O|1|', '05|1|2027-01-04T09:00:00-0300|1|D|001|O|1|', '05|1|2027-01-04T17:00:00-0300|1|S|001|I|1|esqueceu'].join('\n');
  assert.equal(officialFormat(aej), 'AEJ');
  const read = readAej(aej); assert.deepEqual(read.punches.map(p => p.time), ['08:00', '17:00']); assert.equal(read.notes.length, 2);
});
test('ponto: planilha sem padrão, com nome só na primeira linha e horário em fração', async () => {
  const rows = readCsv('Relatório de ponto;;;;;\nFuncionário;Data;Entrada 1;Saída 1;Entrada 2;Saída 2;Total\nPessoa Fictícia;04/01/2027;08:00;12:00;13:00;17:30;08:30\n;05/01/2027;08:00;12:00;13:00;17:00;08:00\n');
  const map = suggestMapping(rows)!; assert.deepEqual(map, {headerRow: 1, person: 0, personKind: 'name', date: 1, dateOrder: 'dmy', marks: [2, 3, 4, 5]});
  const days = groupDays(readTable(rows, map, '2027').punches); assert.equal(days.length, 2); assert.equal(worked(days[0]!.marks), 510);
  const sheet = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Entrada</t></is></c><c r="D1" t="inlineStr"><is><t>Saída</t></is></c></row><row r="2"><c r="A2"><v>12</v></c><c r="B2"><v>46391</v></c><c r="C2"><v>0.333333333333333</v></c><c r="D2"><v>0.708333333333333</v></c></row></sheetData></worksheet>`;
  const book = Buffer.from(zipSync({'xl/worksheets/sheet1.xml': strToU8(sheet), 'xl/sharedStrings.xml': strToU8('<sst><si><t>Matrícula</t></si><si><t>Data</t></si></sst>')}));
  const cells = await readXlsx(book), other = suggestMapping(cells)!; assert.equal(other.personKind, 'code');
  assert.deepEqual(readTable(cells, other, '2027').punches.map(p => [p.person, p.date, p.time]), [['12', '2027-01-04', '08:00'], ['12', '2027-01-04', '17:00']]);
});
test('ponto: turno que passa da meia-noite, tolerância e feriado', () => {
  const punch = (date: string, time: string) => ({person: 'a', kind: 'name' as const, date, time});
  assert.deepEqual(groupDays([punch('2027-01-04', '22:00'), punch('2027-01-05', '05:00')]), [{date: '2027-01-04', marks: ['22:00', '05:00']}]);
  assert.equal(groupDays([punch('2027-01-04', '17:00'), punch('2027-01-05', '08:00')]).length, 2);
  assert.equal(worked(['22:00', '05:00']), 420); assert.equal(worked(['08:00']), null);
  const rules = {journeyMinutes: 480, workdays: [1, 2, 3, 4, 5], holidays: new Set(['2027-01-01'])};
  const day = (date: string, marks: string[], note?: 'ABSENCE') => ({date, marks, note});
  assert.deepEqual(totals([day('2027-01-01', ['08:00', '12:00']), day('2027-01-04', ['08:00', '12:00', '13:00', '17:10']), day('2027-01-05', ['08:00', '12:00', '13:00', '18:00']), day('2027-01-06', [], 'ABSENCE'), day('2027-01-07', ['08:00', '12:00'])], rules),
    {workedMinutes: 1510, extraMinutes: 60, restMinutes: 240, shortMinutes: 240, absences: 1, incomplete: 0});
});
test('IA de colunas: nenhum nome, CPF, data ou empresa sai do ORBE', () => {
  const rows = readCsv('Empresa Segredo Ltda;;;\nNome;Data;Entrada;Saída;Setor da Maria Souza\nMaria Souza;04/01/2027;08:00;17:00;x\n529.982.247-25;05/01/2027;08:00;17:00;y');
  const sent = JSON.stringify(columnPrompt(rows));
  for (const secret of ['Segredo', 'Maria', 'Souza', '529', '04/01', '2027', '08:00']) assert.equal(sent.includes(secret), false, secret);
  assert.ok(sent.includes('99:99')); assert.equal(shape('Ana 12'), 'Aaa 99');
});

const nfe = (issuer: string, recipient: string, type: string) => `<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe35270111222333000181550010000001231000001234" versao="4.00"><ide><mod>55</mod><serie>1</serie><nNF>123</nNF><dhEmi>2027-01-05T10:00:00-03:00</dhEmi><tpNF>${type}</tpNF></ide>
<emit><CNPJ>${issuer}</CNPJ><xNome>A</xNome></emit><dest><CNPJ>${recipient}</CNPJ><xNome>B</xNome></dest><det nItem="1"><prod><cProd>1</cProd><xProd>Item</xProd><NCM>85285200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod></det><total><ICMSTot><vProd>10.00</vProd><vNF>10.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;
test('notas: entrada, saída, evento e nota de outra empresa', () => {
  const a = '11222333000181', b = '11444777000161';
  const out = classifyInvoice(nfe(a, b, '1'), a);
  assert.deepEqual([out.kind, out.direction, out.competence, out.amountCents, out.warning], ['NFE', 'OUT', '2027-01', '1000', null]);
  assert.equal(classifyInvoice(nfe(a, b, '1'), b).direction, 'IN'); assert.equal(classifyInvoice(nfe(a, b, '0'), a).direction, 'IN');
  assert.ok(classifyInvoice(nfe(a, b, '0'), b).warning); assert.ok(classifyInvoice(nfe(a, b, '1'), '99999999000191').warning);
  const event = classifyInvoice(`<procEventoNFe><evento><infEvento><chNFe>35270111222333000181550010000001231000001234</chNFe><dhEvento>2027-02-02T10:00:00-03:00</dhEvento><tpEvento>110111</tpEvento></infEvento></evento></procEventoNFe>`, a);
  assert.deepEqual([event.kind, event.title, event.competence], ['EVENT', 'Cancelamento da nota 123', '2027-01']);
  assert.equal(classifyInvoice('nada', a).kind, 'UNREADABLE');
});

test('PDF: mesmo conteúdo gera os mesmos bytes, com páginas e valores', () => {
  const report = {title: 'Resumo', subtitle: ['Empresa (fictícia)'], columns: [{label: 'Nome', width: 70}, {label: 'Valor', width: 30, right: true}], rows: Array.from({length: 90}, (_, i) => [`Pessoa ${i} – José`, reais(i * 100)]), total: ['Total', '1,00'], footer: 'ORBE'};
  const pdf = reportPdf(report), text = pdf.toString('latin1');
  assert.ok(pdf.equals(reportPdf(report))); assert.ok(text.startsWith('%PDF-1.4')); assert.match(text, /\/Count 3/); assert.ok(text.includes('Empresa \\(fictícia\\)'));
  const start = Number(/startxref\n(\d+)/.exec(text)![1]); assert.equal(text.slice(start, start + 4), 'xref');
  assert.equal(reais(-123456789n), '-1.234.567,89'); assert.equal(reais(5), '0,05');
});
test('feriados nacionais móveis e fixos', () => {
  assert.ok(nationalHolidays(2027).has('2027-03-26')); assert.ok(nationalHolidays(2026).has('2026-04-03')); assert.ok(nationalHolidays(2026).has('2026-11-20'));
});

test('ZIP de notas: usa só os XMLs, pelo nome, e recusa o que não é seguro abrir', async () => {
  const zip = (files: Record<string, string>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]))));
  const read = await xmlFiles(zip({'dezembro/nota1.XML': '<a/>', 'nota2.xml': '<b/>', 'leia.txt': 'x', 'outro.zip': 'x', '__MACOSX/._nota1.xml': 'x'}));
  assert.deepEqual(read.files.map(f => [f.name, f.bytes.toString()]), [['nota1.XML', '<a/>'], ['nota2.xml', '<b/>']]); assert.equal(read.ignored, 2);
  const refuse = (raw: Buffer, text: RegExp) => assert.rejects(xmlFiles(raw), error => error instanceof ZipProblem && text.test(error.message));
  await refuse(zip({'leia.txt': 'x'}), /nenhum XML/); await refuse(Buffer.from('isto não é um zip'), /danificado/); await refuse(zip({'../../fora.xml': '<a/>'}), /danificado/);
  await refuse(zip({'grande.xml': 'x'.repeat(zipLimits.fileBytes + 1)}), /grandes demais/);
  await refuse(zip(Object.fromEntries(Array.from({length: zipLimits.notes + 1}, (_, i) => [`${i}.xml`, '<a/>']))), /mais de 500/);
  // Bit 0 of the flags marks a file with password, in the local header and in the central one.
  const locked = zip({'nota.xml': '<a/>'}); locked[6]! |= 1; locked[locked.indexOf(Buffer.from('PK\x01\x02', 'latin1')) + 8]! |= 1; await refuse(locked, /senha/);
  // A size that lies about the content stops the reading.
  const lying = zip({'nota.xml': '<a/>'.repeat(5000)}); lying.writeUInt32LE(10, lying.indexOf(Buffer.from('PK\x01\x02', 'latin1')) + 24); await refuse(lying, /danificado/);
});
test('e-mail do portal: só chama de volta, sem conteúdo do documento, e escapa o nome do escritório', () => {
  for (const code of ['PORTAL_DIGEST', 'PORTAL_TEAM_DIGEST']) {
  const {subject, body} = builtInMail[code]!, html = renderTemplate(body, {news: 'Há 2 avisos novos', office: 'A & B <x>', link: 'https://orbe.example/portal'}, escapeHtml);
  assert.ok(html.includes('A &amp; B &lt;x&gt;') && html.includes('href="https://orbe.example/portal"') && !html.includes('{{')); assert.ok(!/\{\{/.test(subject));
  assert.deepEqual([...body.matchAll(/{{(\w+)}}/g)].map(m => m[1]), ['news', 'office', 'link']);
  }
});
