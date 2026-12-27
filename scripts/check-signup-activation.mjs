// Development only: real local Keycloak, Mailpit and Nest, disposable database and simulated bank.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {parseEnv} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';

const root=resolve(import.meta.dirname,'..');
const primary=parseEnv(readFileSync(resolve(root,'.env'),'utf8'));
const db=new URL(process.env.DATABASE_URL);
assert.ok(process.env.ORBE_DISPOSABLE_DATABASE==='yes'&&process.env.NODE_ENV==='test'&&db.hostname==='127.0.0.1'&&
  db.port&&db.port!=='5432'&&db.port!==new URL(primary.DATABASE_URL).port&&!db.search);
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
Object.assign(process.env,{ORBE_INTER_MODE:'off',ORBE_PROCESS_ROLE:'api',ORBE_SMTP_HOST:''});
const host='http://127.0.0.1:8080';
const token=await fetch(host+'/realms/master/protocol/openid-connect/token',{method:'POST',redirect:'error',
  body:new URLSearchParams({client_id:'admin-cli',grant_type:'password',username:process.env.KC_BOOTSTRAP_ADMIN_USERNAME||'admin',
    password:process.env.KC_BOOTSTRAP_ADMIN_PASSWORD})});
assert.ok(token.ok);
const headers={Authorization:'Bearer '+(await token.json()).access_token};
const realm=host+'/admin/realms/orbe';
const config=await (await fetch(realm,{headers,redirect:'error'})).json();
assert.ok(config.registrationAllowed&&config.verifyEmail&&config.smtpServer?.host==='orbe-mailpit','Requer Mailpit local.');
const address='orbe-'+randomUUID()+'@example.invalid',pass='Aa!9'+randomUUID();
const users=async()=>await (await fetch(realm+'/users?exact=true&email='+address,{headers,redirect:'error'})).json();
assert.equal((await users()).length,0);
const creds=readFileSync(resolve(process.env.LOCALAPPDATA,'ORBE/local/mailpit-access.txt'),'utf8').trim();
const inbox=async path=>await (await fetch('http://127.0.0.1:8025/api/v1/'+path,{redirect:'error',
  headers:{Authorization:'Basic '+Buffer.from(creds).toString('base64')}})).json();
const require=createRequire(resolve(root,'apps/api/package.json'));
const {NestFactory}=require('@nestjs/core');
const {AppModule}=await import('../apps/api/dist/app.module.js');
const {InterPix}=await import('../apps/api/dist/saas/inter-pix.js');
const {dynamicCode}=await import('../apps/api/dist/saas/pix-code.js');
const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
const app=await NestFactory.create(AppModule,{logger:false,abortOnError:false});
const bank=app.get(InterPix);
let paid=false,created=0;
Object.defineProperties(bank,{mode:{value:'production'},key:{value:'example'},ready:{value:true}});
bank.charge=async(o,create)=>{
  if(create)created++;
  return {txid:o.txid,chave:'example',valor:{original:'49.90'},calendario:{criacao:o.created_at.toISOString(),expiracao:1800},
    pixCopiaECola:dynamicCode('pix.example.com/test','ORBE','TESTE'),status:paid?'CONCLUIDA':'ATIVA',
    pix:paid?[{txid:o.txid,valor:'49.90',horario:new Date().toISOString(),endToEndId:'E'+'7'.repeat(31)}]:[]};
};
app.setGlobalPrefix('api/v1');
await app.listen(0,'127.0.0.1');
const base=await app.getUrl();
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
try{
  const p=await browser.newPage({serviceWorkers:'block'});
  p.setDefaultTimeout(20000);
  await p.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin==='http://localhost:3001'){
      const response=await route.fetch({url:base+url.pathname+url.search,maxRedirects:0});
      if(!response.ok())console.log('API',url.pathname,response.status());return route.fulfill({response,headers:{...response.headers(),'access-control-allow-origin':'http://localhost:3000'}});
    }
    if(['http://localhost:3000','http://localhost:8080'].includes(url.origin))return route.continue();
    return route.abort();
  });
  await p.goto('http://localhost:3000/');
  await p.getByRole('link',{name:'Criar conta'}).click();
  await p.getByRole('button',{name:'Criar conta'}).click();
  await p.locator('[name=email]').fill(address);
  await p.locator('[name=firstName]').fill('Teste');
  await p.locator('[name=lastName]').fill('ORBE');
  await p.locator('[type=submit]').first().click();
  let msg;
  for(let i=0;i<20&&!msg;i++){await sleep(500);msg=(await inbox('messages')).messages.find(m=>m.To[0].Address===address);}
  assert.ok(msg,'Mensagem de verificação ausente');
  assert.equal((await users())[0].emailVerified,false);
  const link=(await inbox('message/'+msg.ID)).Text.match(/http:\/\/localhost:8080\/realms\/orbe\/login-actions\/[^\s]+/)?.[0];
  assert.ok(link);
  await p.goto(link);
  await p.locator('[name=password-new]').fill(pass);
  await p.locator('[name=password-confirm]').fill(pass);
  await p.locator('[type=submit]').first().click();
  const modal=p.getByRole('dialog');
  await modal.getByLabel('Razão social').fill('Escritório de teste');
  await modal.getByLabel('CNPJ do novo escritório').fill('12345678000195');
  const [user]=await users();
  assert.equal(user.emailVerified,true);
  console.log('Cadastro, confirmação local, senha e retorno ao plano OK');
  await modal.getByRole('button',{name:/Gerar QR Code/}).click();
  await modal.getByAltText('QR Code da cobrança Pix').waitFor();
  const database=app.get(TenantDatabaseService);
  const read=()=>database.withUserContext(process.env.ORBE_AUTOMATION_USER_ID,async()=>
    (await database.query("SELECT * FROM saas.pix_orders WHERE cnpj='12345678000195'")).rows);
  const [pending]=await read();
  assert.equal(pending.status,'pending');assert.equal(pending.tenant_id,null);
  assert.notEqual(pending.owner_id,process.env.ORBE_AUTOMATION_USER_ID);
  paid=true;
  await p.waitForURL('http://localhost:3000/inicio',{timeout:45000});
  await p.getByRole('button',{name:'Sair',exact:true}).waitFor();
  const orders=await read();
  assert.equal(orders.length,1);assert.equal(created,1);
  const [active]=orders;
  assert.equal(active.status,'active');
  assert.equal(await p.evaluate(()=>localStorage.getItem('orbe.activeTenant')),active.tenant_id);
  await database.withTenantContext(active.owner_id,active.tenant_id,async()=>{
    const bill=await database.query("SELECT i.paid_cents::int AS cents FROM saas.invoices i JOIN saas.subscriptions s ON i.subscription_id=s.id AND i.tenant_id=s.tenant_id WHERE i.tenant_id=$1 AND s.status='active' AND i.status='paid'",[active.tenant_id]);
    assert.deepEqual(bill.rows,[{cents:4990}]);
    assert.equal((await database.query('SELECT core.is_platform_admin() AS admin')).rows[0].admin,false);
  });
  console.log('Pix simulado, ativação automática, acesso à página inicial, escritório e fatura única OK');
}finally{
  await browser.close();await app.close();
  for(const u of await users())if(u.email===address&&u.firstName==='Teste'&&u.lastName==='ORBE'){
    assert.equal((await fetch(realm+'/users/'+u.id,{headers,method:'DELETE',redirect:'error'})).status,204);
  }
  assert.equal((await users()).length,0);
}
