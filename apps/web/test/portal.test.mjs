import test from 'node:test';
import assert from 'node:assert/strict';
import { amount, cents, clockTimes, folders, hoursMilli, inFolder, lastDay, milliHours, monthGrid, noticesFor, shiftMonth } from '../lib/portal.ts';
import { entryText, entryValue, fromSaved, monthDays, monthlyEntries, newForm, repeatEntries, toPayload } from '../lib/portal-forms.ts';

const id = '00000000-0000-4000-8000-0000000000aa';
test('valores e horas digitados não viram outro número', () => {
  assert.deepEqual(['1.234,56', '1234,5', '1234', '10.50', 'R$ 3,00'].map(cents), ['123456', '123450', '123400', '1050', '300']);
  assert.deepEqual(['', 'abc', '1,234,56', '12,345', '-5', '1.23,45'].map(cents), Array(6).fill(''));
  assert.equal(amount('123456789'), '1.234.567,89'); assert.equal(amount('5'), '0,05'); assert.equal(amount(null), '');
  assert.deepEqual(['2:30', '2,5', '2.5', '10', '1:75', 'x'].map(hoursMilli), [2500, 2500, 2500, 10000, 0, 0]);
  assert.equal(milliHours(2500), '2:30'); assert.equal(milliHours(1333), '1:20');
});
test('horários do ponto aceitam as formas comuns e recusam o que não é hora', () => {
  assert.deepEqual(clockTimes('8 12h 13:00 17h05'), ['08:00', '12:00', '13:00', '17:05']);
  assert.deepEqual(clockTimes(''), []); assert.equal(clockTimes('8 25:00'), null); assert.equal(clockTimes('folga'), null);
});
test('calendário cobre o mês inteiro em semanas completas', () => {
  for (const month of ['2026-02', '2026-12', '2027-01', '2027-05', '2028-02']) {
    const grid = monthGrid(month);
    assert.equal(grid.length % 7, 0); assert.ok(grid.includes(month + '-01') && grid.includes(lastDay(month)));
    assert.equal(new Date(grid[0] + 'T00:00:00Z').getUTCDay(), 0); assert.equal(new Set(grid).size, grid.length);
  }
  assert.equal(shiftMonth('2026-12', 1), '2027-01'); assert.equal(shiftMonth('2027-01', -1), '2026-12'); assert.equal(lastDay('2028-02'), '2028-02-29');
});
test('pastas seguem setor, competência e tipo, e cada arquivo aparece uma vez', () => {
  const file = (sector, competence, kind, direction = null) => ({sector, competence, kind, direction});
  const files = [file('PAYROLL', '2026-12', 'PAYSLIP'), file('FISCAL', '2026-11', 'NFE', 'IN'), file('FISCAL', '2026-12', 'NFE', 'OUT'), file('FISCAL', '2026-12', 'NFE', 'IN'), file('FISCAL', null, 'OTHER')];
  const tree = folders(files);
  assert.deepEqual(tree.map(f => [f.label, f.count]), [['Fiscal', 4], ['Pessoal', 1]]);
  assert.deepEqual(tree[0].folders.map(f => f.label), ['Dezembro de 2026', 'Novembro de 2026', 'Sem competência']);
  assert.deepEqual(tree[0].folders[0].folders.map(f => f.label), ['NF-e · Entrada', 'NF-e · Saída']);
  for (const sector of tree) for (const month of sector.folders) for (const kind of month.folders) assert.equal(files.filter(f => inFolder(f, kind.key)).length, kind.count);
  assert.equal(files.filter(f => inFolder(f, '')).length, files.length); assert.equal(files.filter(f => inFolder(f, tree[0].folders[2].key)).length, 1);
});
test('pedido incompleto explica o que falta e não é enviado', () => {
  for (const kind of ['GENERAL', 'VACATION', 'TERMINATION', 'ENTRIES', 'TIMESHEET', 'ABSENCE', 'CHANGE']) assert.ok(toPayload(kind, newForm(kind, '2026-12')).missing, kind);
  const vacation = newForm('VACATION', '2026-12', id); vacation.data.startDate = '2027-02-01';
  assert.deepEqual(toPayload('VACATION', vacation).payload, {employeeId: id, data: {startDate: '2027-02-01', days: 30, sellDays: 0, absences: 0, advance13: false, splitConsent: false, restDay: 0}});
  vacation.data.days = '31'; assert.ok(toPayload('VACATION', vacation).missing);
});
test('lançamentos vão em milésimos ou centavos e voltam iguais ao rascunho', () => {
  assert.equal(entryValue('OVERTIME_50', '1:30'), 1500); assert.equal(entryValue('ABSENCE', '0,5'), 500); assert.equal(entryValue('ABSENCE', '1:30'), 0); assert.equal(entryValue('BONUS', '150,00'), 15000);
  for (const [type, value] of [['OVERTIME_50', 1500], ['ABSENCE', 500], ['BONUS', 123456]]) assert.equal(entryValue(type, entryText(type, value)), value);
  const form = newForm('ENTRIES', '2026-12'); form.data.items = [{employeeId: id, type: 'BONUS', text: '1.000,00', note: ''}, {employeeId: '', type: '', text: '', note: ''}];
  assert.deepEqual(toPayload('ENTRIES', form).payload.data, {items: [{employeeId: id, type: 'BONUS', value: 100000}]});
  form.data.items[0].text = 'mil'; assert.ok(toPayload('ENTRIES', form).missing);
});
test('ponto envia só os dias preenchidos e reabre o mês inteiro', () => {
  const form = newForm('TIMESHEET', '2026-12'); form.data.people = [{employeeId: id, days: monthDays('2026-12')}];
  form.data.people[0].days[0].text = '8 12 13 17'; form.data.people[0].days[1].note = 'ABSENCE';
  const {data} = toPayload('TIMESHEET', form).payload;
  assert.equal(data.journeyMinutes, 480); assert.deepEqual(data.people[0].days, [{date: '2026-12-01', marks: ['08:00', '12:00', '13:00', '17:00']}, {date: '2026-12-02', marks: [], note: 'ABSENCE'}]);
  const again = fromSaved('TIMESHEET', {employeeId: null, competence: '2026-12', sector: 'PAYROLL', data}, '2027-01');
  assert.equal(again.data.people[0].days.length, 31); assert.deepEqual(toPayload('TIMESHEET', again).payload, {competence: '2026-12', data});
  form.data.people[0].days[2].text = '99'; assert.match(toPayload('TIMESHEET', form).missing, /03\/12\/2026/);
});
test('rescisão só pede o término do contrato quando há prazo, e o aviso combina com o motivo', () => {
  const form = newForm('TERMINATION', '2026-12', id); Object.assign(form.data, {reason: 'NO_CAUSE', date: '2027-01-15', notice: 'paid', contractEnd: '2027-02-01'});
  assert.equal(toPayload('TERMINATION', form).payload.data.contractEnd, undefined);
  assert.equal(toPayload('TERMINATION', form).payload.data.fgtsBalanceCents, undefined);
  Object.assign(form.data, {reason: 'TERM_END', contractEnd: ''}); assert.ok(toPayload('TERMINATION', form).missing);
  assert.deepEqual(noticesFor('RESIGNATION').map(o => o.value), ['worked', 'missed', 'waived']); assert.equal(noticesFor('CAUSE').length, 1);
});
test('admissão guarda o rascunho sem campos vazios nem dependente incompleto', () => {
  const form = newForm('ADMISSION', '2026-12'); form.data.person.name = 'Pessoa Exemplo'; form.data.person.dependents = [{name: '', birthDate: '', cpf: '', relation: '', incomeTax: true, familyAllowance: false}, {name: 'Filho Exemplo', birthDate: '2020-01-01', cpf: '', relation: '03', incomeTax: true, familyAllowance: true}];
  const {data} = toPayload('ADMISSION', form).payload;
  assert.equal(data.person.dependents.length, 1); assert.ok(!('endDate' in data.contract)); assert.equal(data.person.nationality, '105');
  assert.deepEqual(toPayload('ADMISSION', fromSaved('ADMISSION', {employeeId: null, competence: null, sector: 'PAYROLL', data}, '2026-12')).payload.data, data);
});

test('repetir o mês anterior copia só o escolhido e não repete o que já está na lista', () => {
  const items = [{employeeId: id, type: 'LOAN', value: 15050}, {employeeId: id, type: 'LOAN', value: 2000}, {employeeId: id, type: 'OVERTIME_50', value: 2500}, {employeeId: id, type: 'HEALTH_PLAN', value: 9000}];
  const blank = newForm('ENTRIES', '2027-01').data.items, first = repeatEntries(blank, items, monthlyEntries);
  assert.equal(first.added, 3); assert.deepEqual(first.lines.map(l => [l.type, l.text, l.note]), [['LOAN', '150,50', ''], ['LOAN', '20,00', ''], ['HEALTH_PLAN', '90,00', '']]);
  const again = repeatEntries(first.lines, items, [...monthlyEntries, 'OVERTIME_50']); assert.equal(again.added, 1); assert.equal(again.lines.at(-1).text, '2:30');
  assert.deepEqual(repeatEntries(blank, items, []), {lines: blank, added: 0});
});
