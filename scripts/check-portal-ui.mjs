// Screens of the client portal, in the running system. Reads and checks are real; everything that would write is answered here, so no data changes.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

process.loadEnvFile(resolve(import.meta.dirname, '../.env'));
const origin = 'http://localhost:3000', api = 'http://localhost:3001/api/v1', shots = process.env.ORBE_PORTAL_SHOTS;
if (shots) mkdirSync(shots, {recursive: true});
const channel = process.env.ORBE_BROWSER || (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'chrome' : undefined);
const browser = await chromium.launch({channel}), context = await browser.newContext({viewport: {width: 1440, height: 960}}), page = await context.newPage();
page.setDefaultTimeout(12_000);
const errors = [], written = [];
let where = 'login', clientOnly = false;
page.on('pageerror', error => errors.push(`${where} JS ${error.message.slice(0, 200)}`));
page.on('console', m => { if (/Content Security Policy/i.test(m.text())) errors.push(`${where} CSP ${m.text().slice(0, 200)}`); });
page.on('response', r => { if (r.url().startsWith(api) && !r.ok() && r.request().method() !== 'OPTIONS') errors.push(`${where} ${new URL(r.url()).pathname.slice(7)} HTTP ${r.status()}`); });
await page.route(api + '/**', async route => {
  const request = route.request(), path = new URL(request.url()).pathname.slice(7), method = request.method();
  if (path === '/me' && clientOnly) { const response = await route.fetch(), body = await response.json(); return route.fulfill({response, json: {...body, memberships: body.memberships.map(m => ({...m, client: true}))}}); }
  if (path === '/tenants/current/client-portal' && method === 'GET' && clientOnly) { const response = await route.fetch(); return route.fulfill({response, json: {...await response.json(), client: true, manage: false}}); }
  if (path.endsWith('0000000000bb/candidate')) return route.fulfill({json: null});
  if (method === 'GET' || method === 'OPTIONS' || path.endsWith('/check') || path === '/monitoring/web') return route.continue();
  written.push({path, method, body: request.postDataJSON?.()});
  if (path.endsWith('/zip')) return route.fulfill({json: {added: 3, duplicates: 1, ignored: 1, directions: {IN: 2, OUT: 1}, warnings: [], failed: [{name: 'quebrado.xml', text: 'O XML não pôde ser lido.'}]}});
  if (path === '/public/admission/open') return route.fulfill({json: {company: 'Empresa Exemplo', expiresAt: '2027-01-10T12:00:00Z'}});
  return route.fulfill({json: {id: '00000000-0000-4000-8000-0000000000bb', code: '26-TESTE1', status: 'draft', revision: 1, checks: [], received: true}});
});
const quiet = () => page.waitForLoadState('networkidle'), button = name => page.getByRole('button', {name, exact: true}).first();
async function look(name, wait = true) {
  if (wait) await quiet();
  if (shots) await page.screenshot({path: resolve(shots, name + '.png'), fullPage: true});
  const alerts = (await page.locator('main [role=alert]').filter({visible: true}).allInnerTexts()).filter(Boolean);
  if (alerts.length) errors.push(name + ': ' + alerts.join(' '));
}
async function small(name, wait = true) {
  await page.setViewportSize({width: 375, height: 812}); if (wait) await quiet(); else await page.waitForTimeout(400);
  if (shots) await page.screenshot({path: resolve(shots, name + '-celular.png'), fullPage: true});
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (wide > 0) errors.push(`${name} passa ${wide}px da tela pequena`);
  await page.setViewportSize({width: 1440, height: 960});
}
async function pick(label, text) { const field = page.getByRole('combobox', {name: label, exact: false}).first(); await field.click(); if (text) await field.fill(text); await page.locator('main [role=listbox] [role=option]').first().click(); }
const form = async (label, view = 'home') => { await page.goto(`${origin}/portal?view=${view}`); await quiet(); await page.getByRole('button', {name: new RegExp('^' + label)}).filter({visible: true}).first().click(); await page.getByRole('heading', {name: label, exact: true}).waitFor(); };
const checked = () => page.waitForResponse(r => r.url().endsWith('/check') && r.ok());
try {
  await page.goto(origin + '/portal'); await page.getByRole('button', {name: /Entrar no portal/}).click();
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL); await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD); await page.locator('#kc-login').click();
  await page.getByRole('heading', {name: 'O que você precisa?'}).waitFor();
  const companies = page.locator('select').filter({has: page.locator('option', {hasText: 'Brisa'})}).first();
  await companies.selectOption({label: (await companies.locator('option', {hasText: 'Brisa'}).first().innerText())}); await quiet();
  const views = {home: 'Início', people: 'Pessoal', documents: 'Documentos', invoices: 'Notas fiscais', calendar: 'Calendário', requests: 'Solicitações', access: 'Acessos'};
  for (const [view, name] of Object.entries(views)) { where = name; await page.goto(`${origin}/portal?view=${view}`); await page.getByRole('tab', {name, selected: true}).waitFor(); await look('portal-' + view); await small('portal-' + view); }
  where = 'Calendário'; await page.goto(origin + '/portal?view=calendar'); await quiet(); const title = page.locator('section[aria-label="Calendário"] h2'), before = await title.innerText(); await page.getByRole('button', {name: 'Próximo mês'}).click(); assert.notEqual(await title.innerText(), before);
  console.log('Início, pessoal, documentos, notas, calendário, solicitações e acessos OK, também no celular');

  where = 'Pastas e prévia'; const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>';
  const sample = (n, more) => ({id: `00000000-0000-4000-8000-00000000010${n}`, documentId: `00000000-0000-4000-8000-00000000020${n}`, competence: '2026-12', direction: null, origin: 'office', dueOn: null, needs: 'none', warning: null, publishedAt: '2026-12-20T12:00:00Z', createdAt: '2026-12-20T12:00:00Z', mediaType: 'application/pdf', fileName: 'exemplo.pdf', byteSize: '400', done: null, viewed: false, ...more});
  const samples = [sample(1, {sector: 'PAYROLL', kind: 'PAYROLL_SUMMARY', title: 'Resumo da folha', needs: 'approve'}), sample(2, {sector: 'FISCAL', kind: 'NFE', direction: 'OUT', title: 'NF-e 100', mediaType: 'application/xml', fileName: 'nota.xml'}), sample(3, {sector: 'FISCAL', kind: 'GUIDE', competence: '2026-11', title: 'Guia de exemplo', dueOn: '2026-12-20'})];
  const filesApi = url => /\/client-portal\/(companies\/[^/]+\/files|files\/[^/]+\/content)$/.test(url.pathname);
  await page.route(filesApi, route => { if (route.request().method() === 'OPTIONS') return route.continue(); const id = new URL(route.request().url()).pathname.match(/files\/([^/]+)\/content/)?.[1], file = samples.find(f => f.id === id); return route.fulfill({headers: {'access-control-allow-origin': origin}, json: file ? {fileName: file.fileName, mediaType: file.mediaType, sha256: 'x', base64: Buffer.from(file.mediaType.endsWith('xml') ? '<nota><numero>100</numero></nota>' : pdf).toString('base64')} : samples}); });
  await page.goto(origin + '/portal?view=documents'); const tree = page.getByRole('navigation', {name: 'Pastas'}), names = page.getByRole('list', {name: 'Arquivos'}).getByRole('button'); await tree.waitFor(); assert.equal(await names.count(), 3);
  await tree.getByRole('button', {name: /^Fiscal/}).click(); assert.equal(await names.count(), 2); await tree.getByRole('button', {name: /^Dezembro de 2026/}).click(); assert.equal(await names.count(), 1);
  await names.first().click(); await page.getByRole('complementary', {name: 'NF-e 100'}).getByText('<numero>100</numero>').waitFor(); await look('pastas-xml');
  await tree.getByRole('button', {name: /^Pessoal/}).click(); await names.first().click(); const side = page.getByRole('complementary', {name: 'Resumo da folha'}); await side.locator('iframe').waitFor(); await side.getByRole('button', {name: 'Aprovar'}).waitFor(); await page.waitForTimeout(800); assert.equal(await side.getByRole('link', {name: 'Baixar'}).getAttribute('download'), 'exemplo.pdf'); await look('pastas-pdf', false); await small('pastas', false); // the PDF reader keeps the page busy
  const answered = page.waitForRequest(r => r.url().endsWith('/actions') && r.method() === 'POST'); await side.getByRole('button', {name: 'Aprovar'}).click(); assert.deepEqual((await answered).postDataJSON(), {action: 'approved'}); await page.unroute(filesApi);
  console.log('Pastas, prévia de PDF e XML e aprovação OK');

  where = 'Férias'; await form('Férias'); await pick('Funcionário'); let answer = checked(); await page.getByLabel(/^Início das férias/).fill('2027-03-01'); assert.ok(Array.isArray((await (await answer).json()).checks)); await page.getByRole('list', {name: 'Conferência'}).waitFor(); await look('ferias'); await small('ferias');
  where = 'Rescisão'; await form('Rescisão'); await pick('Funcionário'); await page.getByLabel(/^Motivo/).selectOption('NO_CAUSE'); await page.getByLabel(/^Aviso-prévio/).selectOption('paid'); answer = checked(); await page.getByLabel(/^Último dia/).fill('2026-12-31'); await answer;
  const preview = page.getByRole('region', {name: 'Prévia da rescisão'}); await preview.getByText('Saldo de salário').waitFor(); assert.match(await preview.innerText(), /Estimativa/); assert.match(await preview.innerText(), /Férias vencidas/); await look('rescisao'); await small('rescisao');
  where = 'Lançamentos'; await form('Lançamentos da folha'); await pick('Funcionário'); await page.getByLabel('Lançamento', {exact: true}).selectOption('OVERTIME_50'); answer = checked(); await page.getByLabel('Horas (2:30)').fill('2:30'); const line = (await answer).request().postDataJSON().data.items[0]; assert.equal(line.value, 2500); await look('lancamentos'); await small('lancamentos');
  const previous = url => url.pathname.endsWith('/previous-entries'); await page.route(previous, route => route.request().method() === 'OPTIONS' ? route.continue() : route.fulfill({headers: {'access-control-allow-origin': origin}, json: {competence: '2026-11', left: 1, items: [{employeeId: line.employeeId, type: 'HEALTH_PLAN', value: 12000}, {employeeId: line.employeeId, type: 'BONUS', value: 5000}]}}));
  await button('Repetir mês anterior').click(); const past = page.getByRole('group', {name: /^Lançamentos de/}); assert.ok(await past.getByLabel(/^Plano de saúde/).isChecked()); assert.ok(!await past.getByLabel(/^Prêmio/).isChecked()); await look('repetir'); await small('repetir');
  answer = checked(); await past.getByRole('button', {name: 'Copiar para este mês'}).click(); assert.deepEqual((await answer).request().postDataJSON().data.items.map(i => [i.type, i.value]), [['OVERTIME_50', 2500], ['HEALTH_PLAN', 12000]]); await page.getByText(/1 lançamento copiado/).waitFor(); await page.unroute(previous);
  where = 'Notas em ZIP'; await page.goto(origin + '/portal?view=invoices'); await button('Enviar notas').click(); await page.locator('input[type=file][accept*=".zip"]').setInputFiles({name: 'notas.zip', mimeType: 'application/x-zip-compressed', buffer: Buffer.from('zip de exemplo')}); await page.getByText(/3 notas guardadas \(Entradas? 2 · Saídas? 1\)/).waitFor(); await page.getByText('quebrado.xml: O XML não pôde ser lido.').waitFor(); assert.deepEqual(Object.keys(written.at(-1).body), ['fileName', 'base64']); await look('notas-zip'); await small('notas-zip');
  where = 'Ponto'; await form('Ponto'); await pick('Ou digite para'); await page.getByLabel('Horários de 01/12').fill('8 12 13 17:30'); await checked(); await page.getByText(/trabalhadas/).waitFor(); await look('ponto'); await small('ponto');
  where = 'Admissão'; await form('Admissão');
  for (const [step, name] of ['Pessoa', 'Contrato', 'Jornada', 'Benefícios', 'Dependentes', 'Documentos'].entries()) { await page.getByRole('button', {name: `${step + 1}. ${name}`}).click(); await look('admissao-' + (step + 1)); if (step < 2) await small('admissao-' + (step + 1)); }
  assert.ok(await button('Enviar ao escritório').isDisabled(), 'admissão vazia não pode ser enviada');
  await page.getByRole('button', {name: '1. Pessoa'}).click(); await page.getByLabel(/^Nome completo/).fill('Pessoa Exemplo'); await checked(); await button('Salvar rascunho').click(); await page.getByText('Rascunho salvo.').waitFor();
  assert.equal(written.at(-1).body.submit, false); assert.equal(written.at(-1).body.data.person.name, 'Pessoa Exemplo');
  for (const kind of ['Afastamento', 'Alteração de contrato']) { where = kind; await form(kind, 'people'); await look(kind.split(' ')[0].toLowerCase()); }
  where = 'Outro pedido'; await form('Outro pedido'); await look('outro');
  console.log('Férias, rescisão com prévia, lançamentos, ponto, admissão em 6 etapas, afastamento e alteração OK');

  for (const [view, name] of Object.entries({requests: 'Solicitações', publications: 'Publicações', news: 'Avisos e calendário', access: 'Acessos e empresa'})) { where = 'Atendimento ' + name; await page.goto(`${origin}/atendimento?view=${view}`); await page.getByRole('tab', {name, selected: true}).waitFor(); await look('atendimento-' + view); await small('atendimento-' + view); }
  where = 'Avisos por e-mail'; await page.goto(origin + '/atendimento?view=news'); const notices = page.getByRole('region', {name: 'Avisos por e-mail'}); const toClients = notices.getByRole('group', {name: 'Aos clientes'}), toTeam = notices.getByRole('group', {name: 'À equipe'}); await toTeam.waitFor(); for (const group of [toClients, toTeam]) { assert.equal(await group.getByLabel('Envio').inputValue(), 'off'); await group.getByText('Ver como fica o e-mail').click(); } await toClients.getByText(/Há 2 avisos novos no portal/).waitFor(); await toTeam.getByText(/Há 2 solicitações de clientes esperando/).waitFor(); await look('avisos-email'); await small('avisos-email');
  page.once('dialog', dialog => void dialog.accept()); await toTeam.getByLabel('Envio').selectOption('daily'); await notices.getByText('Escolha salva.').waitFor(); assert.deepEqual(written.at(-1).body, {audience: 'team', mode: 'daily'});
  await notices.getByLabel(/^Quero receber os avisos da equipe/).click(); await notices.getByText('Você não vai receber os avisos.').waitFor(); assert.deepEqual([written.at(-1).path.endsWith('/mail/mine'), written.at(-1).body], [true, {enabled: false}]);
  const receivers = notices.getByRole('group', {name: 'Quem recebe'}); await receivers.getByRole('button', {name: /^Escolher setores de/}).first().click(); assert.equal(await receivers.getByRole('checkbox').count(), 5); await receivers.getByLabel('Fiscal').uncheck(); await look('avisos-setores'); await small('avisos-setores');
  await receivers.getByRole('button', {name: 'Salvar setores'}).click(); await notices.getByText('Setores salvos.').waitFor(); assert.match(written.at(-1).path, /\/mail\/people\/[0-9a-f-]{36}$/); assert.deepEqual(written.at(-1).body, {sectors: ['GENERAL', 'ACCOUNTING', 'PAYROLL', 'CORPORATE']});
  where = 'Endereço antigo'; await page.goto(origin + '/portal?view=protocols'); await page.waitForURL('**/protocolos?view=protocols'); await page.getByRole('tab', {name: 'Protocolos', selected: true}).waitFor();
  console.log('Atendimento do escritório e endereços antigos OK');

  where = 'Menu do cliente'; clientOnly = true; await page.goto(origin + '/portal'); await page.getByRole('heading', {name: 'O que você precisa?'}).waitFor(); await quiet();
  assert.equal(await page.getByRole('navigation', {name: 'Módulos do sistema'}).filter({visible: true}).count(), 0); assert.equal(await page.getByLabel('Pesquisar módulo').filter({visible: true}).count(), 0); await page.getByLabel(/^Quero receber/).click(); await page.getByText('Avisos desligados.').waitFor(); assert.deepEqual(written.at(-1).body, {enabled: false}); await look('cliente');
  await page.goto(origin + '/admin/foundation'); await page.waitForURL('**/portal'); await small('cliente');
  await page.evaluate(() => localStorage.removeItem('orbe.client')); clientOnly = false; await page.unroute(api + '/me').catch(() => {});

  where = 'Candidato'; await page.goto(origin + '/admissao'); await page.getByRole('heading', {name: 'Link indisponível'}).waitFor();
  const guest = await browser.newPage(), foreign = []; guest.on('request', r => foreign.push(r.url())); guest.on('pageerror', e => errors.push('Candidato JS ' + e.message));
  let sent; await guest.route(api + '/public/**', route => { if (route.request().method() === 'OPTIONS') return route.continue(); assert.equal(route.request().headers().authorization, undefined); if (route.request().url().endsWith('submit')) sent = route.request().postDataJSON(); return route.fulfill({headers: {'access-control-allow-origin': origin}, json: {company: 'Empresa Exemplo', expiresAt: '2027-01-10T12:00:00Z', received: true}}); });
  const code = 'x'.repeat(43); await guest.goto(origin + '/admissao#' + code); await guest.getByRole('heading', {name: 'Seus dados para a admissão'}).waitFor(); assert.ok(!guest.url().includes(code));
  if (shots) await guest.screenshot({path: resolve(shots, 'candidato.png'), fullPage: true});
  await guest.getByLabel(/^Nome completo/).fill('Pessoa Exemplo'); await guest.getByLabel(/^CPF/).fill('529.982.247-25'); await guest.getByLabel(/^Data de nascimento/).fill('1995-05-10'); await guest.getByRole('button', {name: 'Enviar meus dados'}).click(); await guest.getByRole('heading', {name: 'Dados enviados'}).waitFor();
  assert.equal(sent.token, code); assert.ok(foreign.every(url => !url.includes(code) && !url.includes(':8080')), 'o código do link não pode sair no endereço');
  await guest.setViewportSize({width: 375, height: 812}); assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  console.log('Menu só do cliente e página do candidato OK');
  assert.deepEqual([...new Set(errors)], []);
  console.log('Telas do portal OK. Gravações interceptadas:', written.length);
} catch (error) {
  console.log('Parou em:', where, page.url()); if (shots) await page.screenshot({path: resolve(shots, 'falha.png'), fullPage: true}); console.log([...new Set(errors)].join('\n')); console.log(String(error?.message).slice(0, 900)); process.exitCode = 1;
} finally { await browser.close(); }
