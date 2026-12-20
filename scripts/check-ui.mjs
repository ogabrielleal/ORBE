import { chromium } from 'playwright';
import { actions } from '../apps/web/lib/department-actions.ts';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
process.loadEnvFile(resolve(root, '.env'));
const app = resolve(root, 'apps/web/app');
const routes = readdirSync(app, {recursive:true})
  .filter(file => file.endsWith('page.tsx'))
  .map(file => '/' + relative(app, dirname(resolve(app, file))).replaceAll('\\','/')).sort();
const origin = 'http://localhost:3000';
const api = 'http://localhost:3001/api/v1';
const channel = process.env.ORBE_BROWSER || (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'chrome' : undefined);
const browser = await chromium.launch({channel});
const page = await browser.newPage({viewport:{width:1440,height:960}});
page.setDefaultTimeout(12000);
const errors = new Set();
const requests = [];
let current = 'login';
page.on('pageerror', err => errors.add(current + ' JS ' + err.message.slice(0,160)));
page.on('response', res => {
  if (!res.url().startsWith(api) || res.request().method() === 'OPTIONS') return;
  const path = new URL(res.url()).pathname.slice(7);
  requests.push(path);
  if (!res.ok()) errors.add(current + ' ' + path + ' HTTP ' + res.status());
});
async function settle() {
  await page.waitForLoadState('networkidle');
  await page.locator('main h1').first().waitFor();
}
try {
  await page.goto(origin);
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
  const mainNav=page.getByRole('navigation',{name:'Departamentos principais'});
  assert.equal(await mainNav.getByRole('link').count(),3);
  await page.getByRole('button',{name:'Todos os módulos'}).click();
  await page.getByRole('link',{name:'Societário e legalização'}).waitFor();
  await page.getByLabel('Pesquisar módulo').fill('rescisao');
  await page.getByRole('link',{name:'DP · Calcular férias, 13º ou rescisão'}).waitFor();
  await page.keyboard.press('Escape');
  await mainNav.waitFor();
  await page.setViewportSize({width:375,height:812});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.getByRole('link',{name:'Configurações de cálculo'}).click();
  await page.locator('details.engine-card[open]').waitFor();
  await page.setViewportSize({width:1440,height:960});
  await page.goto(origin);
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
  console.log('Login, início, catálogo, busca, versão móvel e configurações OK');
  for (const route of routes) {
    current = route;
    const before = requests.length;
    try {
      if (route !== '/') await page.goto(origin + route);
      await settle();
      assert.equal(new URL(page.url()).pathname, route);
      const heading = await page.locator('main h1').first().innerText();
      if (await page.getByRole('button',{name:'Entrar',exact:true}).count()) errors.add(route + ' sessão ausente');
      const tabs = page.locator('nav.management-tabs button, nav.foundation-tabs button');
      const count = await tabs.count();
      for(let i=0;i<count;i++){
        current = route + ' / ' + (await tabs.nth(i).innerText()).split('\n')[0];
        await tabs.nth(i).click();
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(100);
      }
      let forms = 0;
      if(route === '/departments/operations'){
        const select = page.getByLabel('Processo',{exact:false}).first();
        const options = await select.locator('option').evaluateAll(list=>list.map(o=>o.value));
        assert.deepEqual(options.sort(),Object.keys(actions).sort());
        for (const value of options){
          current = route + ' / ' + value;
          await select.selectOption(value);
          assert.equal(await select.inputValue(),value);
          const action = actions[value];
          if (action.method === 'GET' && !action.target) {
            const response = page.waitForResponse(r=>r.url()===api+action.path && r.request().method()==='GET');
            await page.getByRole('button',{name:'Executar operação',exact:true}).click();
            const res = await response;
            if (res.ok()) await page.getByText('Resultado da operação',{exact:true}).waitFor();
          }
          forms++;
        }
      }
      const alerts = await page.locator('[role=alert],.error,.engine-error,.production-error,.foundation-error,.management-error').allInnerTexts();
      for (const alert of alerts) if (alert.trim()) errors.add(route+' '+alert.slice(0,120));
      console.log(route,heading,'| API',requests.length-before,'| abas',count,'| processos',forms);
    } catch(err) {
      errors.add(current + ' ' + err.message.split('\n')[0]);
    }
  }
  current='Configurações de cálculo em empresa simulada';
  // The real GET is covered above. Test the editor with a separate fixture to avoid changing customer data.
  const endpoint=api+'/tenants/current/calculation-defaults';
  assert.ok(requests.includes('/tenants/current/calculation-defaults'));
  const fixture={id:'10000000-0000-4000-8000-000000000003',name:'Teste da interface',cnpj:'00000000000000',preferences:{},revision:0};
  const employerId='10000000-0000-4000-8000-000000000004',partnerId='10000000-0000-4000-8000-000000000005';
  await page.route(endpoint,async route=>{
    const req=route.request();
    if(req.method()==='PUT'){
      const body=req.postDataJSON();
      assert.equal(body.establishmentId,fixture.id);
      assert.equal(body.revision,fixture.revision);
      fixture.preferences=body.preferences;
      fixture.revision++;
      await route.fulfill({json:fixture});
    }else await route.fulfill({json:{offices:[fixture],employers:[{id:employerId,establishmentId:fixture.id,code:'E'}],
      partners:[{id:partnerId,employerId,code:'P'}]}});
  });
  await page.goto(origin+'/departments/operations');
  await settle();
  const settings=page.locator('details.engine-card');
  await settings.locator('summary').first().click();
  await settings.getByLabel('Empresa e CNPJ').selectOption(fixture.id);
  await settings.getByLabel('Empregador').selectOption(employerId);
  await settings.getByLabel('Sócio (matrícula)').selectOption(partnerId);
  await settings.getByLabel('Código do pacote de folha').fill('TESTE-DP');
  await settings.locator('summary').last().click();
  await settings.getByLabel('Despesa de remuneração').fill('TESTE-CONTABIL');
  await settings.getByLabel('Tributo para lote validado').fill('IBS');
  const selectAction=page.getByLabel('Processo',{exact:false}).first();
  const amount=page.locator('.engine-fields label').filter({hasText:'Pró-labore bruto'}).locator('input');
  for(const value of ['2500,50','2680,15']){
    await settings.getByLabel('Pró-labore mensal').fill(value);
    await settings.getByRole('button',{name:'Salvar como padrão'}).click();
    await settings.getByText('Padrões salvos',{exact:false}).waitFor();
    await selectAction.selectOption('partnerPay');
    await amount.waitFor();
    assert.equal(await amount.inputValue(),value);
    assert.equal(fixture.preferences.proLaboreCents,value.replace(',',''));
  }
  await page.reload();
  await settle();
  await page.locator('summary').filter({hasText:fixture.name}).waitFor();
  await selectAction.selectOption('partnerPay');
  assert.equal(await amount.inputValue(),'2680,15');
  assert.equal(fixture.revision,2);
  await selectAction.selectOption('accountingPayrollPost');
  assert.equal(await page.locator('.engine-fields').getByLabel('Despesa de remuneração').inputValue(),'TESTE-CONTABIL');
  await selectAction.selectOption('fiscalFromBatch');
  assert.equal(await page.locator('.engine-fields').getByLabel('Tributo do pacote').inputValue(),'IBS');
  await selectAction.selectOption('payrollSpecial');
  const runMode=page.getByLabel('Tipo de folha').first();
  await runMode.selectOption('THIRTEENTH');
  assert.equal(await page.getByLabel('Parcela do 13º').count(),1);
  await runMode.selectOption('TERMINATION');
  assert.equal(await page.getByLabel('Parcela do 13º').count(),0);
  assert.equal(await page.getByLabel('Código da rescisão').count(),1);
  await runMode.selectOption('VACATION');
  assert.equal(await page.getByLabel('Código da rescisão').count(),0);
  await page.unroute(endpoint);
  console.log('Interface OK com empresa simulada, gravação, alteração e reaplicação de pró-labore');
  assert.ok(requests.includes('/me'),'O teste não acessou a identidade da API');
  await page.goto(origin);
  await page.getByRole('button',{name:'Sair',exact:true}).click();
  await page.getByRole('button',{name:'Entrar',exact:true}).waitFor();
  console.log('Logout OK');
  console.log(routes.length, 'rotas,',requests.length,'requisições,',errors.size,'falhas');
  for(const err of errors) console.error(err);
  if(errors.size) process.exitCode=1;
} finally {
  await browser.close();
}
