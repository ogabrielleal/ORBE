// Monitoring, laws and legal search in the browser. Reads real pages; every write is simulated, so nothing is approved here.
// Usage: node scripts/check-monitoring-ui.mjs [folder for the screenshots]
import assert from 'node:assert/strict';
import {existsSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from 'playwright';

process.loadEnvFile(resolve(import.meta.dirname,'../.env'));
const folder=process.argv[2],origin='http://localhost:3000',api='http://localhost:3001/api/v1';
if(folder)mkdirSync(folder,{recursive:true});
const channel=process.env.ORBE_BROWSER||(existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')?'chrome':undefined);
const browser=await chromium.launch({channel}),page=await browser.newPage({viewport:{width:1440,height:960}});
page.setDefaultTimeout(15000);
const errors=[],writes=[];
page.on('pageerror',e=>errors.push('JS '+e.message.slice(0,200)));
page.on('response',r=>{if(r.url().startsWith(api)&&!r.ok()&&r.request().method()!=='OPTIONS')errors.push(new URL(r.url()).pathname+' HTTP '+r.status());});
const shot=async name=>{if(folder)await page.screenshot({path:resolve(folder,name+'.png'),fullPage:true});};
const cors={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-credentials':'true'};
const answer=(route,body)=>route.fulfill({status:200,headers:cors,contentType:'application/json',body:JSON.stringify(body)});
const narrow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'a página passou da largura');
try{
  await page.goto(origin);
  await page.getByRole('link',{name:'Entrar',exact:true}).click();
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();

  await page.goto(origin+'/technology?view=monitoring');
  await page.getByRole('heading',{name:'Rotas mais lentas'}).waitFor();
  assert.ok(await page.getByText('Banco de dados',{exact:true}).count());
  await shot('monitoramento');
  const chart=page.getByRole('img',{name:/Tempo de resposta da API/});
  if(await chart.count()){await chart.focus();await page.keyboard.press('ArrowLeft');await page.getByText(/chamadas · /).waitFor();}
  await page.getByRole('button',{name:'1 hora',exact:true}).click();
  await page.waitForLoadState('networkidle');
  await page.setViewportSize({width:390,height:844});await narrow();await shot('monitoramento-celular');
  await page.setViewportSize({width:1440,height:960});

  // The review is simulated: approving a law is a decision of a person.
  await page.route(api+'/platform/technology/legal/versions/*/review',route=>{
    if(route.request().method()==='OPTIONS')return route.fallback();
    writes.push(route.request().postDataJSON());return answer(route,{status:'approved'});});
  await page.route(api+'/platform/technology/legal/sources/*/collect',route=>route.request().method()==='OPTIONS'?route.fallback():answer(route,{result:'same'}));
  await page.goto(origin+'/technology?view=laws');
  await page.getByRole('heading',{name:'Legislação',exact:true}).waitFor();
  const search=page.getByRole('searchbox',{name:'Buscar em normas'});
  await search.fill('LC 116');
  await shot('leis');
  await page.getByRole('button',{name:'Conferir',exact:true}).first().click();
  const dialog=page.getByRole('dialog');
  await dialog.getByText(/Texto \(\d+ trechos\)/).waitFor();
  await dialog.getByRole('searchbox',{name:'Buscar no texto'}).fill('mínima');
  await dialog.getByText('Art. 8-A',{exact:true}).waitFor();
  await shot('lei-conferencia');
  assert.ok(await dialog.getByRole('button',{name:'Rejeitar'}).isDisabled(),'rejeitar exige motivo');
  await dialog.getByRole('button',{name:'Verificar agora'}).click();
  await dialog.getByText(/não mudou/).waitFor();
  await dialog.getByRole('button',{name:'Aprovar texto'}).click();
  await dialog.getByText(/texto aprovado/).waitFor();
  assert.deepEqual(writes,[{decision:'approve'}]);

  await page.goto(origin+'/departments/operations?module=fiscal');
  await page.getByRole('navigation',{name:'Rotinas de Fiscal'}).getByRole('button',{name:'Catálogo fiscal',exact:true}).click();
  await page.getByRole('button',{name:'Legislação',exact:true}).click();
  const box=page.getByRole('region',{name:'Legislação'});
  const ask=async text=>{await box.getByRole('searchbox').fill(text);await box.getByRole('button',{name:'Buscar',exact:true}).click();};
  await ask('alíquota mínima do ISS');
  await box.getByText('Art. 8-A',{exact:true}).first().waitFor();
  assert.ok(await box.getByText('texto ainda não conferido').count(),'rascunho precisa de aviso');
  assert.equal(await box.getByRole('button',{name:'Resumir com IA'}).count(),0,'IA desligada não aparece');
  await shot('busca-leis');
  await ask('receita de bolo de chocolate');
  await box.getByText(/Nenhum trecho responde com segurança/).waitFor();
  await page.setViewportSize({width:390,height:844});await narrow();await page.setViewportSize({width:1440,height:960});

  // How it will look after the approval, with a simulated answer.
  const passage={id:'1',label:'Art. 8-A',context:'LC 116/2003 · ISS\nDA ALÍQUOTA DE TESTE',content:'Art. 8o-A. A alíquota mínima do Imposto é de 2% (dois por cento).',title:'LC 116/2003 · ISS',url:'https://www.planalto.gov.br/',status:'approved',collectedAt:'2026-12-30T00:00:00Z',effectiveFrom:null,strong:true};
  await page.route(api+'/tenants/current/legal/search?*',route=>route.request().method()==='OPTIONS'?route.fallback():answer(route,{ai:true,results:[passage]}));
  let reply={status:'answered',answer:'A alíquota mínima do ISS é de 2%.',citations:[{label:passage.label,title:passage.title,url:passage.url,quote:'A alíquota mínima do Imposto é de 2%'}]};
  await page.route(api+'/legal/ask',route=>route.request().method()==='OPTIONS'?route.fallback():answer(route,reply));
  await ask('alíquota mínima do ISS');
  await box.getByText('DA ALÍQUOTA DE TESTE').waitFor();
  await box.getByRole('button',{name:'Resumir com IA'}).click();
  await box.getByText('Resposta da IA, para conferência').waitFor();
  await shot('resposta-simulada');
  reply={status:'refused',reason:'unsupported_number',citations:[]};
  await box.getByRole('button',{name:'Resumir com IA'}).click();
  await box.getByText(/número que não está na lei/).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Monitoramento, legislação e busca: OK');
}catch(error){await shot('erro');console.log(errors.join('\n'));throw error;}
finally{await browser.close();}
