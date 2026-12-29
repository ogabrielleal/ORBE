// Real local login. All payment requests are intercepted, with a fictitious nonpayable QR.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
process.loadEnvFile(new URL('../.env',import.meta.url));
const home='http://localhost:3000',api='http://localhost:3001/api/v1/checkout/pix';
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
const page=await browser.newPage({locale:'pt-BR'});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(12000);
try{
  const plans=await (await page.request.get(api+'/plans')).json();
  assert.deepEqual(plans.plans.map(p=>p.cents),[9990,19990,39990,79990]);
  const txid='1234567890abcdef1234567890abcdef';
  const order={txid,automatic:true,cents:9990,status:'pending',pix:'ORBE - SIMULACAO SEM VALIDADE',description:'Empresa de teste · CNPJ 11222333000181 · 01/01/2026',expiresAt:new Date(Date.now()+600000).toISOString()};
  let count=0;
  await page.route(api+'**',async route=>{
    const req=route.request();
    const suffix=req.url().slice(api.length);
    if(suffix==='/plans')return route.fulfill({json:{...plans,mode:'sandbox',automatic:true}});
    if(req.method()!=='POST'||!req.headers().authorization){errors.push('Invalid request');return route.abort();}
    if(suffix===''){
      count++;
      const body=req.postDataJSON();
      assert.deepEqual(body,{automatic:true,legalName:'Empresa de teste',cnpj:'11222333000181',plan:'pix-essencial',cents:9990});
      return route.fulfill({json:order});
    }
    if(suffix==='/'+txid+'/check')return route.fulfill({json:{...order,status:'simulated',pix:null}});
    return route.abort();
  });
  await page.goto(home+'/#planos',{waitUntil:'networkidle'});
  assert.equal(await page.locator('#planos article').count(),4);
  for(const plan of plans.plans){
    const card=page.locator('#planos article').filter({hasText:plan.name});
    assert.equal(await card.count(),1);
    const text=await card.innerText();
    for(const price of [plan.cents,plan.regularCents])assert.ok(text.includes((price/100).toFixed(2).replace('.',',')));
  }
  for(const width of [320,390,768,941,1440]){
    await page.setViewportSize({width,height:820});
    assert.ok(await page.locator('#planos').evaluate(el=>el.scrollWidth<=innerWidth));
  }
  await page.getByRole('button',{name:'Escolher Essencial'}).click();
  const login=page.getByRole('button',{name:'Entrar para pagar'});
  await login.click();
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  const modal=page.getByRole('dialog');
  await modal.getByLabel('Razão social').fill('Empresa de teste');
  await modal.getByLabel('CNPJ do novo escritório').fill('11222333000181');
  const automatic=modal.getByRole('checkbox',{name:/Escolher Pix Automático/});
  assert.equal(await automatic.isChecked(),false);
  assert.match(await modal.innerText(),/7º mês/);
  assert.match(await modal.innerText(),/149,90/);
  await automatic.check();
  await modal.getByRole('button',{name:/Gerar QR Code/}).click();
  await modal.getByAltText('QR Code da cobrança Pix').waitFor();
  assert.ok(await modal.locator('img').evaluate(el=>el.complete&&el.naturalWidth>0));
  assert.equal(await modal.getByLabel('Pix Copia e Cola').inputValue(),order.pix);
  for(const width of [320,390,950]){
    await page.setViewportSize({width,height:785});
    assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth),'QR overflow '+width);
  }
  await modal.getByRole('button',{name:'Verificar agora'}).click();
  await modal.getByText(/Simulação concluída/).waitFor();
  assert.equal(count,1);assert.deepEqual(errors,[]);
  console.log('Preços, login, QR simulado, cópia, telas pequenas e confirmação de teste OK');
}finally{await browser.close();}
