import {chromium} from 'playwright';
import { actions } from '../apps/web/lib/department-actions.ts';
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
  await page.goto(home);
  await check('inicio-publico');
  assert.equal(new URL(page.url()).pathname,'/');
  assert.equal(await page.getByRole('link',{name:'Entrar',exact:true}).getAttribute('href'),'/inicio');
  await page.getByRole('link',{name:'Ver demonstração'}).click();
  const tour=page.locator('#demonstracao');
  const pin=tour.locator(':scope > div');
  const clips=tour.locator('video');
  assert.equal(await clips.count(),3);
  const seek=async fraction=>pin.evaluate((node,fraction)=>{
    const area=node.parentElement;
    const distance=area.offsetHeight-node.offsetHeight;
    const start=area.getBoundingClientRect().top+window.scrollY-parseFloat(getComputedStyle(node).top);
    window.scrollTo({top:start+distance*fraction,behavior:'instant'});
  },fraction);
  for(const [index,name] of ['Fiscal','Pessoal','Contábil'].entries()){
    await seek((index+.5)/3);
    await page.getByRole('button',{name,exact:true,pressed:true}).waitFor();
    await page.waitForFunction(i=>{
      const video=document.querySelectorAll('#demonstracao video')[i];
      return !video.hidden&&video.readyState>=2&&video.paused&&video.currentTime>1&&video.currentTime<4;
    },index);
  }
  await button('Reproduzir vídeo').click();
  await button('Pausar vídeo').click();
  await button('Reproduzir vídeo').waitFor();
  assert.ok(await clips.nth(2).evaluate(v=>v.paused));
  for(const [width,height] of [[1280,640],[675,768],[375,667]]){
    await page.setViewportSize({width,height});
    await seek(.5);
    await page.getByRole('button',{name:'Pessoal',exact:true,pressed:true}).waitFor();
    assert.ok(await pin.evaluate(node=>{
      const style=getComputedStyle(node);
      return style.position==='sticky'&&node.offsetHeight+parseFloat(style.top)<=window.innerHeight+1;
    }),width+' × '+height);
  }
  await page.setViewportSize({width:1280,height:830});
  await page.emulateMedia({reducedMotion:'reduce'});
  await button('Pessoal').click();
  assert.equal(await pin.evaluate(el=>getComputedStyle(el).position),'static');
  assert.equal(await clips.nth(1).evaluate(v=>!v.hidden&&v.paused),true);
  await page.emulateMedia({reducedMotion:'no-preference'});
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
  await button('Abrir menu').click();
  await page.getByRole('navigation',{name:'Serviços'}).waitFor();
  await page.keyboard.press('Escape');
  await button('Abrir menu').waitFor();
  assert.equal(await button('Abrir menu').evaluate(el=>el===document.activeElement),true);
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
  await page.getByRole('heading',{name:'O que você precisa?'}).waitFor();
  await page.goto(home+'/protocolos');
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
  assert.equal(await options.count(),Object.keys(actions).length);
  const processSearch=page.getByRole('searchbox',{name:'Buscar processo'});
  await processSearch.fill('rescisao ferias');
  await page.locator('.process-options').getByRole('button',{name:/13º/}).click();
  await page.waitForURL('**view=payrollSpecial**');
  await page.waitForFunction(()=>document.getElementById('current-process')?.value==='payrollSpecial');
  assert.equal(await processSearch.inputValue(),'');
  assert.equal(await page.getByRole('combobox',{name:'Processo',exact:true}).inputValue(),'payrollSpecial');
  const companyApi=api+'/tenants/current/establishments';
  const documentsApi=api+'/tenants/current/documents';
  await page.route(companyApi,route=>route.fulfill({json:[
    {id:'test-a',legalName:'Empresa A',cnpj:'Teste A'},{id:'test-b',legalName:'Empresa B',cnpj:'Teste B'}
  ]}));
  await page.route(documentsApi,route=>route.fulfill({json:[
    {id:fakeId,fileName:'Teste.xml',uploadedAt:new Date().toISOString(),status:'active'},
    {id:'old',fileName:'Antigo.xml',uploadedAt:new Date().toISOString(),status:'archived'}
  ]}));
  await page.goto(home+'/departments/official?view=esocial');
  await page.getByRole('heading',{name:/eSocial · Preparar/}).waitFor();
  await check('esocial');
  const file=page.getByRole('combobox',{name:'Documento de origem'});
  await company.selectOption('test-a');
  assert.equal(await file.locator('option').count(),2);
  await file.selectOption(fakeId);
  await company.selectOption('test-b');
  assert.equal(await file.inputValue(),'');
  await button('Informar ID').last().click();
  await page.getByRole('textbox',{name:'Documento de origem'}).fill('rascunho');
  await button('Escolher na lista').click();
  assert.equal(await file.inputValue(),'');
  await page.unroute(companyApi);
  await page.unroute(documentsApi);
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
