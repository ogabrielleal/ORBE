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
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
  console.log('Login Keycloak OK');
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
