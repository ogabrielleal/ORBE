import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
process.loadEnvFile(resolve(import.meta.dirname,'../.env'));
const home='http://localhost:3000';
const api='http://localhost:3001/api/v1';
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||(existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')?'chrome':undefined)});
const page=await browser.newPage({viewport:{width:1280,height:830},locale:'pt-BR'});
const failures=[];
page.on('pageerror',error=>failures.push(error.message));
page.setDefaultTimeout(9000);
const check=async name=>{
  await page.waitForLoadState('networkidle');
  if(process.env.ORBE_TEST_SCREENSHOTS)await page.screenshot({path:'.tmp/'+name+'.png'});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),name);
};
const button=name=>page.getByRole('button',{name,exact:true});
const sent=[];
const fakeId='00000000-0000-4000-8000-000000000099';
try{
  await page.route(api+'/public/service-inquiries',route=>{
    sent.push(route.request().postDataJSON());
    return route.fulfill({status:201,json:{protocol:fakeId}});
  });
  await page.goto(home+'/servicos');
  await check('services');
  assert.equal(new URL(page.url()).pathname,'/servicos');
  await button('Fiscal').click();
  await page.getByText('Apuração de ICMS').waitFor();
  for(const name of ['Contábil','Pessoal']){
    await button(name).click();
    assert.doesNotMatch(await page.locator('main').innerText(),/ICMS/);
  }
  await page.setViewportSize({width:375,height:812});
  await check('services-mobile');
  await page.getByRole('link',{name:'Solicitar proposta'}).click();
  await page.getByLabel('Nome do escritório').fill('Escritório de teste');
  await page.getByLabel('E-mail para contato').fill('orbe@example.org');
  await page.getByLabel('Quantidade de empresas').fill('3');
  await page.getByLabel(/Autorizo/).check();
  await button('Enviar pedido de proposta').click();
  await page.locator('form').getByRole('alert').waitFor();
  assert.equal(sent.length,0);
  await page.getByRole('checkbox',{name:'Pessoal'}).check();
  await button('Enviar pedido de proposta').click();
  await page.getByText(fakeId).waitFor();
  assert.deepEqual(sent,[{officeName:'Escritório de teste',email:'orbe@example.org',departments:['payroll'],companyCount:3,contactRequested:true}]);
  await page.getByRole('link',{name:'Portal do cliente'}).first().click();
  await button('Entrar no portal').waitFor();
  await check('portal-entry');
  const intake=api+'/tenants/current/portal/intake';
  const posted=[];
  await page.route(intake+'-options',route=>route.fulfill({json:[
    {id:fakeId,cnpj:'Teste A',legalName:'A',services:[{department:'PAYROLL',name:'Folha de teste',code:'DP-FOLHA'}]},
    {id:'test-b',cnpj:'Teste B',legalName:'B',services:[]}
  ]}));
  await page.route(intake,route=>{
    if(route.request().method()==='POST'){
      posted.push(route.request().postDataJSON());return route.fulfill({json:{requestCode:'PROTOCOLO-TESTE'}});
    }
    return route.fulfill({json:[]});
  });
  await button('Entrar no portal').click();
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  const tab=page.getByRole('tab',{name:'Nova solicitação'});
  await tab.waitFor();
  await check('portal-mobile');
  await page.getByLabel('Assunto').fill('Rascunho');
  await tab.press('End');
  await page.getByRole('tab',{name:'Entregas',selected:true}).waitFor();
  assert.equal(await page.getByRole('tab',{name:'Entregas'}).getAttribute('aria-selected'),'true');
  await page.keyboard.press('ArrowRight');
  await page.getByRole('tab',{name:'Nova solicitação',selected:true}).waitFor();
  assert.equal(await page.getByLabel('Assunto').inputValue(),'Rascunho');
  await button('Cancelar edição').click();
  assert.equal(await page.getByLabel('Assunto').inputValue(),'');
  const company=page.getByRole('combobox',{name:'Estabelecimento'});
  await company.selectOption(fakeId);
  const dept=page.getByRole('combobox',{name:'Departamento'});
  assert.doesNotMatch(await dept.innerText(),/Fiscal/);
  await dept.selectOption('PAYROLL');
  const service=page.getByRole('combobox',{name:'Serviço'});
  assert.equal(await service.inputValue(),'DP-FOLHA');
  await company.selectOption('test-b');
  assert.equal(await service.inputValue(),'');
  assert.equal(await button('Registrar solicitação').isDisabled(),true);
  await company.selectOption(fakeId);await dept.selectOption('PAYROLL');
  await page.getByLabel('Assunto').fill('Solicitação simulada');
  await button('Registrar solicitação').click();
  await page.getByText(/PROTOCOLO-TESTE/).waitFor();
  assert.equal(posted[0].serviceCode,'DP-FOLHA');
  assert.equal(posted[0].establishmentId,fakeId);
  await page.getByRole('button',{name:/Módulos/}).click();
  await page.getByRole('link',{name:'Assinatura e faturas'}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Administração',exact:true}).count(),0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByLabel('Pesquisar módulo').fill('CRM');
  await page.getByText('Nenhum resultado. Tente outro termo.').waitFor();
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:1280,height:830});
  await check('portal-wide');
  const crm=api+'/admin/platform/service-inquiries';
  const changes=[];
  await page.route(crm+'**',async route=>{
    if(route.request().method()==='PATCH'){
      const {status}=route.request().postDataJSON();
      changes.push(status);return route.fulfill({json:{id:fakeId,status}});
    }
    return route.fulfill({json:[{...sent[0],id:fakeId,status:'new',createdAt:new Date().toISOString()}]});
  });
  await page.goto(home+'/admin/foundation?view=CRM');
  await page.locator('summary').filter({hasText:'Pedidos de proposta'}).click();
  await check('crm');
  for(const label of ['Marcar contato realizado','Encerrar pedido','Reabrir pedido'])await button(label).click();
  await button('Marcar contato realizado').waitFor();
  assert.deepEqual(changes,['contacted','closed','new']);
  const task={id:fakeId,workCode:'TEST-GED',departmentCode:'PAYROLL',title:'Tarefa de teste',status:'triage',cnpj:'Teste A',competence:'2026-12'};
  await page.route(api+'/tenants/current/workflow/tasks',route=>route.fulfill({json:[task]}));
  await page.route(api+'/tenants/current/workflow/tasks/'+fakeId,route=>route.fulfill({json:task}));
  await page.goto(home+'/operations');
  await page.getByRole('button',{name:/TEST-GED/}).click();
  await button('Enviar documento para esta tarefa').click();
  await page.getByText(/Vincular à tarefa/).waitFor();
  await page.getByLabel('Arquivo para envio').setInputFiles({name:'simulacao.txt',mimeType:'text/plain',buffer:Buffer.from('Teste')});
  assert.equal(await button('Enviar e vincular').isEnabled(),true);
  await button('Cancelar envio').click();
  assert.equal(await button('Enviar e vincular').isEnabled(),false);
  await button('Desmarcar tarefa').click();
  await page.getByText(/O arquivo ficará em Documentos/).waitFor();
  await page.goto(home+'/departments/operations?view=corporateValidate');
  const filters=page.getByRole('navigation',{name:'Filtrar processos'});
  const options=page.getByRole('combobox',{name:'Processo'}).first().locator('option');
  for(const label of ['Societário','Pessoal','Fiscal','Contábil','Regras']){
    await filters.getByRole('button',{name:label,exact:true}).click();
    await filters.getByRole('button',{name:label,exact:true,pressed:true}).waitFor();
    const names=await options.allInnerTexts();
    assert.ok(names.length>0&&names.every(x=>x.startsWith(label+' · ')),label);
  }
  await filters.getByRole('button',{name:'Todos'}).click();
  await filters.getByRole('button',{name:'Todos',pressed:true}).waitFor();
  assert.equal(await options.count(),78);
  await page.goto(home+'/departments/official?view=esocial');
  await page.getByRole('heading',{name:/eSocial · Preparar/}).waitFor();
  await check('esocial');
  assert.doesNotMatch(await page.locator('main').innerText(),/ICMS/);
  await page.goto(home+'/departments/official?view=ecd');
  await button('Validar ECD').waitFor();
  assert.doesNotMatch(await page.locator('main').innerText(),/ICMS/);
  await page.goto(home+'/portal');
  await button('Sair').click();
  await button('Entrar no portal').waitFor();
  assert.deepEqual(failures,[]);
  console.log('Serviços e CRM simulados, login e saída do cliente, menu, abas, rascunho, eSocial e ECD OK');
}finally{await browser.close();}
