import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const db=new URL(process.env.DATABASE_URL);
const root=resolve(import.meta.dirname,'..');
process.loadEnvFile(resolve(root,'.env'));
assert.ok(process.env.ORBE_DISPOSABLE_DATABASE==='yes'&&process.env.NODE_ENV==='test'&&db.hostname==='127.0.0.1'&&
  db.port&&db.port!=='5432'&&!db.search);
process.chdir(resolve(root,'apps/api'));
const dir=mkdtempSync(resolve(tmpdir(),'orbe-qa-'));
Object.assign(process.env,{ORBE_SETTINGS_DIR:dir,ORBE_INTER_MODE:'off',ORBE_PROCESS_ROLE:'api',ORBE_SMTP_HOST:''});
const require=createRequire(resolve(root,'apps/api/package.json'));
const {NestFactory}=require('@nestjs/core');
const {AppModule}=await import('../apps/api/dist/app.module.js');
const app=await NestFactory.create(AppModule,{logger:false,abortOnError:false});
app.setGlobalPrefix('api/v1');
await app.listen(0,'127.0.0.1');
const base=await app.getUrl();
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
try{
  const page=await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin==='http://localhost:3001'){
      const response=await route.fetch({url:base+url.pathname+url.search,maxRedirects:0});
      return route.fulfill({response,headers:{...response.headers(),'access-control-allow-origin':'http://localhost:3000'}});
    }
    if(['http://localhost:3000','http://localhost:8080'].includes(url.origin))return route.continue();
    return route.abort();
  });
  await page.goto('http://localhost:3000/inicio');
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
  await page.goto('http://localhost:3000/admin/foundation?view=Configura%C3%A7%C3%B5es');
  await page.locator('#integration-HOST').fill('smtp.example.org');
  await page.locator('#integration-PASSWORD').fill('mock-password');
  const result=page.waitForResponse(r=>r.url().endsWith('/integration-settings/smtp')&&r.request().method()==='PATCH');
  await page.getByRole('button',{name:'Salvar rascunho'}).click();
  const response=await result;
  assert.equal(response.status(),200);
  assert.doesNotMatch(await response.text(),/mock-password/);
  await page.getByText(/Rascunho salvo/).waitFor();
  await page.reload();
  assert.equal(await page.locator('#integration-HOST').inputValue(),'smtp.example.org');
  assert.equal(await page.locator('#integration-PASSWORD').inputValue(),'');
  await page.getByText('Remover ao salvar').click();
  await page.getByRole('button',{name:'Salvar rascunho'}).click();
  await page.getByText(/Rascunho salvo/).waitFor();
  assert.equal(await page.getByText('Remover ao salvar').count(),0);
  await page.getByRole('button',{name:/Pix .* Homo/}).click();
  await page.getByText('Pix Automático · Mensalidades').click();
  await page.getByRole('button',{name:'Gerar QR de teste'}).click();
  await page.getByText(/Ative o sandbox do Inter/).waitFor();
  await page.getByRole('button',{name:/Pix .* Prod/}).click();
  assert.equal(await page.getByRole('button',{name:'Gerar QR de teste'}).count(),0);
  console.log('Pix Automático bloqueado sem credenciais e separado da produção');
  console.log('Admin · salvar, ocultar senha, recarregar e remover OK');
}finally{
  await browser.close();
  await app.close();
  rmSync(dir,{recursive:true,force:true});
}
