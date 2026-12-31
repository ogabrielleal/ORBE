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
  .map(file => '/' + relative(app, dirname(resolve(app, file))).replaceAll('\\','/')).filter(route => route !== '/admissao').sort(); // the candidate page has no menu or sign-in: check-portal-ui.mjs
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
  await page.getByRole('link',{name:'Entrar',exact:true}).click();
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
  const mainNav=page.getByRole('navigation',{name:'Departamentos principais'});
  assert.equal(await mainNav.getByRole('link').count(),4);
  let checkedSections=0;
  current='Painéis por departamento';
  for(const name of ['Fiscal','Contábil','Pessoal']){
    const start=requests.length;
    const checkScope=async()=>{
      if(name==='Fiscal')return;
      const content=await page.locator('#moduleContent').innerText();
      assert.doesNotMatch(content,/Apuração por tributo|Pacote fiscal|Regime tributário/i);
      if(await page.getByText(/Dados fictícios/).count())assert.doesNotMatch(content,/\b(ICMS|COFINS|PIS)\b/i);
      assert.ok(!requests.slice(start).some(path=>path.includes('/department-dashboard/fiscal')),name+' consultou o quadro fiscal');
    };
    await mainNav.getByRole('link',{name:new RegExp('^'+name)}).click();
    const heading=page.getByRole('heading',{name:name==='Fiscal'?'Apuração por tributo':name==='Pessoal'?'Impostos e encargos':'Movimentação por conta',exact:true});
    await heading.waitFor();
    await checkScope();
    const previous=await page.getByLabel('Competência',{exact:true}).inputValue();
    assert.match(previous,/^\d{4}-\d{2}$/);
    await page.getByRole('button',{name:'Mês anterior'}).click();
    await heading.waitFor();
    assert.notEqual(await page.getByLabel('Competência',{exact:true}).inputValue(),previous);
    await page.getByRole('button',{name:'Próximo mês'}).click();
    await heading.waitFor();
    assert.equal(await page.getByLabel('Competência',{exact:true}).inputValue(),previous);
    const nav=page.getByRole('navigation',{name:'Rotinas de '+name});
    const companyControl=page.getByRole('combobox',{name:'Empresa',exact:true});
    const selected=await companyControl.inputValue();
    await companyControl.selectOption('all');
    await page.getByRole('heading',{name:'Carteira de empresas'}).waitFor();
    await companyControl.selectOption(selected);
    await heading.waitFor();
    await nav.getByRole('button',{name:'Relatórios',exact:true}).click();
    await page.getByRole('button',{name:'Exportar CSV'}).waitFor();
    await checkScope();
    if(selected.startsWith('demo')){
      const download=page.waitForEvent('download');
      const csv=page.getByRole('button',{name:'Exportar CSV'});
      await csv.click();
      assert.match((await download).suggestedFilename(),/\.csv$/);
      const [section,action]=name==='Pessoal'?['13º salário','Calcular 1ª parcela']:name==='Fiscal'?['Apurações','Calcular apuração']:['Lançamentos','Validar lançamento'];
      await nav.getByRole('button',{name:section,exact:true}).click();
      await page.getByRole('button',{name:action,exact:true}).click();
      await page.getByRole('button',{name:'Calcular exemplo',exact:true}).click();
      await page.locator('dl dd').filter({hasText:name==='Pessoal'?'1.500,00':name==='Fiscal'?'80,00':'0,00'}).first().waitFor();
    }
    await checkScope();
    await nav.getByRole('button',{name:'Visão geral',exact:true}).click();
    await page.setViewportSize({width:375,height:812});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),name+' em tela pequena');
    if(selected.startsWith('demo')){
      const routines=page.getByRole('combobox',{name:'Rotinas de '+name});
      const items=await routines.locator('option').evaluateAll(options=>options.map(o=>o.value));
      assert.ok(items.length>=10);
      for(const item of items){
        await routines.selectOption(item);
        await page.waitForFunction(()=>!document.querySelector('#moduleContent [role=status]')?.textContent.includes('Atualizando'));
        await checkScope();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),name+' / '+item);
        checkedSections++;
      }
    }
    await page.setViewportSize({width:1440,height:960});
    await page.goto(origin+'/inicio');await mainNav.waitFor();
  }
  console.log('Painéis fiscal, contábil e pessoal OK com competência e visualização móvel. Seções de demonstração:',checkedSections);
  current='Menu, busca e histórico';
  const menu=page.getByRole('navigation',{name:'Módulos do sistema'});
  const find=page.getByLabel('Pesquisar módulo');
  await menu.getByRole('button',{name:'Submenu de Tarefas e documentos'}).click();
  await menu.getByRole('link',{name:'Documentos',exact:true}).click();
  await page.getByRole('tab',{name:'Documentos',selected:true}).waitFor();
  await page.getByRole('tab',{name:'Fila de tarefas'}).click();
  await page.getByRole('tab',{name:'Fila de tarefas',selected:true}).waitFor();
  await page.goBack();
  await page.getByRole('tab',{name:'Documentos',selected:true}).waitFor();
  await page.goForward();
  await page.getByRole('tab',{name:'Fila de tarefas',selected:true}).waitFor();
  await page.keyboard.press('/');
  await find.waitFor();
  assert.equal(await find.evaluate(el=>el===document.activeElement),true);
  await find.fill('GED');
  await page.keyboard.press('Enter');
  await page.getByRole('tab',{name:'Documentos',selected:true}).waitFor();
  await page.reload();
  await page.getByRole('tab',{name:'Documentos',selected:true}).waitFor();
  await page.keyboard.press('Control+k');
  await find.fill('Pessoal férias afastamentos');
  await page.getByRole('option',{name:/Férias e afastamentos/}).click();
  const routineMenu=page.getByRole('navigation',{name:'Rotinas de Pessoal'});
  const currentRoutine=()=>routineMenu.locator('[aria-current=page]').innerText();
  await page.locator('#moduleContent h2').filter({hasText:'Férias e afastamentos'}).first().waitFor();
  assert.match(await currentRoutine(),/Férias e afastamentos/);
  await routineMenu.getByRole('button',{name:'Folha mensal',exact:true}).click();
  await page.waitForURL('**&routine=monthly');
  await page.goBack();
  await page.locator('#moduleContent h2').filter({hasText:'Férias e afastamentos'}).first().waitFor();
  await page.setViewportSize({width:375,height:812});
  const mobileRoutine=page.getByRole('combobox',{name:'Rotinas de Pessoal'});
  assert.equal(await mobileRoutine.inputValue(),'vacations');
  await mobileRoutine.selectOption('monthly');
  await page.waitForURL('**&routine=monthly');
  const toggle=page.getByRole('button',{name:'Módulos',exact:true});
  await toggle.click();
  await menu.getByRole('button',{name:'Submenu de Administração'}).click();
  await menu.getByRole('link',{name:'Comercial'}).waitFor();
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
  await page.setViewportSize({width:1440,height:960});
  await page.goto(origin+'/inicio');
  await mainNav.waitFor();
  console.log('Menu, documentos, busca, recarga, voltar e rotina móvel OK');
  current='Rótulos e cancelamento';
  await page.getByRole('link',{name:'Carteira de clientes'}).click();
  await settle();
  const account=page.getByLabel('Razão social');
  await account.fill('Rascunho');
  await page.getByRole('button',{name:'Cancelar edição'}).click();
  assert.equal(await account.inputValue(),'');
  await page.getByRole('button',{name:'Alterar estabelecimento',exact:true}).click();
  await page.getByRole('button',{name:'Salvar alterações'}).waitFor();
  await page.getByRole('button',{name:'Cancelar edição'}).click();
  await page.goto(origin+'/inicio');
  await mainNav.waitFor();
  current='Atalhos do catálogo';
  for(const name of ['Financeiro interno','Indicadores e relatórios','Financeiro de clientes','Comercial']){
    await page.getByRole('button',{name:'Todos os módulos'}).click();
    await page.locator('#workspace').getByRole('link',{name,exact:true}).click();
    await settle();
    const active=page.locator('main [data-submenu] button[aria-pressed=true]');
    assert.equal(await active.innerText(),name);
    await page.goto(origin+'/inicio');
    await mainNav.waitFor();
  }
  current='Cadastro e edição na Carteira';
  const accountApi=api+'/tenants/current/client-accounts';
  const testAccounts=[];
  const submitted=[];
  await page.route(accountApi+'**',async route=>{
    const req=route.request();
    if(req.method()==='GET')return route.fulfill({json:testAccounts});
    const data=req.postDataJSON();
    submitted.push(req.method());
    if(req.method()==='POST')testAccounts.push({...data,id:'10000000-0000-4000-8000-000000000001',status:'active'});
    if(req.method()==='PATCH')Object.assign(testAccounts[0],data);
    return route.fulfill({json:testAccounts[0]});
  });
  await page.getByRole('link',{name:'Carteira de clientes'}).click();
  await settle();
  await account.fill('Teste isolado');
  await page.locator('.foundation-form button[type=submit]').click();
  await page.getByRole('cell',{name:'Teste isolado',exact:true}).waitFor();
  const popup=page.getByRole('dialog');
  const change=async row=>{
    await row.getByRole('button',{name:/^Abrir detalhes de/}).click();
    await popup.getByRole('button',{name:'Alterar',exact:true}).click();
    await popup.waitFor({state:'detached'});
  };
  const alter=page.getByRole('row').filter({hasText:'Teste isolado'});
  await change(alter);
  assert.equal(await account.inputValue(),'Teste isolado');
  await account.fill('Descartar rascunho');
  await page.getByRole('button',{name:'Cancelar edição'}).click();
  await change(alter);
  assert.equal(await account.inputValue(),'Teste isolado');
  await account.fill('Cadastro alterado');
  await page.getByRole('button',{name:'Salvar alterações'}).click();
  await page.getByRole('cell',{name:'Cadastro alterado',exact:true}).waitFor();
  assert.deepEqual(submitted,['POST','PATCH']);
  current='Busca, ordenação, filtros e paginação da Carteira';
  testAccounts.splice(0,testAccounts.length,...Array.from({length:12},(_,i)=>({
    id:'20000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
    legalName:'Agência '+(i+1),status:i%2?'inactive':'active'
  })));
  await page.reload();
  const accounts=page.getByRole('table',{name:'Contas de clientes'});
  const pagination=page.getByRole('navigation',{name:'Páginas de Contas de clientes'});
  await pagination.waitFor();
  assert.equal(await accounts.locator('tbody tr').count(),10);
  await pagination.getByRole('button',{name:'Próxima'}).click();
  assert.equal(await accounts.locator('tbody tr').count(),2);
  const sortName=accounts.getByRole('button',{name:'Razão social'});
  await sortName.click();
  await sortName.click();
  assert.equal(await accounts.locator('tbody tr').first().getByRole('cell').first().innerText(),'Agência 12');
  const search=page.getByRole('searchbox',{name:'Buscar em Contas de clientes'});
  await search.fill('1 agencia');
  const tools=page.locator('.list-tools').filter({has:search});
  await tools.getByRole('combobox',{name:'Situação'}).selectOption({label:'Ativo'});
  assert.equal(await accounts.locator('tbody tr').count(),2);
  await change(accounts.locator('tbody tr').first());
  assert.equal(await account.inputValue(),'Agência 11');
  await tools.getByRole('button',{name:'Limpar filtros'}).click();
  assert.equal(await search.inputValue(),'');
  assert.equal(await accounts.locator('tbody tr').count(),10);
  assert.deepEqual(submitted,['POST','PATCH']);
  await page.unroute(accountApi+'**');
  await page.goto(origin+'/inicio');
  await mainNav.waitFor();
  console.log('Atalhos e cadastro, cancelamento e alteração isolados OK');
  await page.getByRole('button',{name:'Todos os módulos'}).click();
  await page.locator('#workspace').getByRole('link',{name:'Societário',exact:true}).waitFor();
  await page.keyboard.press('Control+k');
  await page.getByLabel('Pesquisar módulo').fill('rescisao');
  await page.getByRole('option',{name:/Pessoal · Calcular férias, 13º ou rescisão/}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Voltar ao início'}).waitFor();
  await page.keyboard.press('Escape');
  await mainNav.waitFor();
  await page.setViewportSize({width:375,height:812});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.getByRole('link',{name:'Configurações de cálculo'}).click();
  await page.locator('details.engine-card[open]').waitFor();
  await page.setViewportSize({width:1440,height:960});
  await page.goto(origin+'/inicio');
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
  console.log('Login, início, catálogo, busca, versão móvel e configurações OK');
  for (const route of routes) {
    current = route;
    const before = requests.length;
    try {
      await page.goto(origin + route);
      await settle();
      assert.equal(new URL(page.url()).pathname, route);
      if(route==='/expansion'){
        const opened=requests.slice(before).filter(p=>p.includes('/expansion/'));
        assert.deepEqual(opened.sort(),['/tenants/current/expansion/dashboard','/tenants/current/expansion/engagements']);
      }
      const heading = await page.locator('main h1').first().innerText();
      if(route!=='/servicos'&&route!=='/'){
        assert.equal(await menu.locator('[aria-current=page]').innerText(),heading);
        assert.equal(await page.getByRole('button',{name:'Sair',exact:true}).count(),1);
      }
      if (await page.getByRole('button',{name:'Entrar',exact:true}).count()) errors.add(route + ' sessão ausente');
      const tabs = page.locator('main [data-submenu]:not([aria-label="Filtrar processos"]) button');
      const count = await tabs.count();
      for(let i=0;i<count;i++){
        current = route + ' / ' + (await tabs.nth(i).innerText()).split('\n')[0];
        await tabs.nth(i).click();
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(100);
        assert.equal(await tabs.nth(i).evaluate(el=>el.matches('[aria-pressed=true],[aria-selected=true]')),true,current);
        await page.setViewportSize({width:375,height:812});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),current);
        await page.setViewportSize({width:1440,height:960});
      }
      let forms = 0;
      if(route === '/departments/operations'){
        const select = page.getByRole('combobox',{name:'Processo',exact:true});
        const options = await select.locator('option').evaluateAll(list=>list.map(o=>o.value));
        assert.deepEqual(options.sort(),Object.keys(actions).sort());
        for (const value of options){
          current = route + ' / ' + value;
          await select.selectOption(value);
          await page.waitForFunction(({el,value})=>el.value===value && new URLSearchParams(location.search).get('view')===value,
            {el:await select.elementHandle(),value});
          assert.equal(await select.inputValue(),value);
          const action = actions[value];
          if (action.method === 'GET' && !action.target) {
            const response = page.waitForResponse(r=>r.url()===api+action.path && r.request().method()==='GET');
            await page.locator('[data-action="execute"]').click();
            const res = await response;
            if (res.ok()) await page.getByText('Resultado da operação',{exact:true}).waitFor();
          }
          forms++;
        }
      }
      // O Next anuncia o título da aba para leitores de tela em um componente próprio.
      const alerts = await page.locator('[role=alert],.error,.engine-error,.production-error,.foundation-error,.management-error')
        .evaluateAll(nodes=>nodes.filter(el=>el.getRootNode().host?.localName!=='next-route-announcer').map(el=>el.innerText));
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
  const pack=(code,department,regime,rules,terminations=[])=>({code,name:'Pacote '+code,department,regime,jurisdictionType:'FEDERAL',jurisdictionCode:'BR',rules,terminations});
  await page.route(endpoint+'/options',route=>route.fulfill({json:{departments:['payroll','fiscal','accounting'],
    packs:[pack('TESTE-DP','payroll','GENERAL',[],['TESTE']),pack('TESTE-FISCAL','fiscal','SIMPLES',[{code:'R1',tax:'IBS'},{code:'R2',tax:'CBS'}])],
    accounts:[{code:'TESTE-CONTABIL',name:'Salários',type:'EXPENSE'},{code:'1.01',name:'Caixa',type:'ASSET'}],obligations:[],categories:['CLT']}}));
  await page.route(endpoint+'/'+fixture.id+'/suggestions',route=>route.fulfill({json:{notes:2,unread:0,canEditCompany:false,
    company:{city:null,state:null,stateRegistration:null,municipalRegistration:null,regime:'SIMPLES'},
    found:{city:[{value:'3550308',source:'NF-e 2 de 10/09/2026',count:2}],state:[{value:'SP',source:'NF-e 2 de 10/09/2026',count:2}],
      stateRegistration:[],municipalRegistration:[],regime:[{value:'SIMPLES',source:'NF-e 2 de 10/09/2026',count:2}],incidence:[]}}}));
  const pickFrom=async(scope,label,search,option)=>{
    const input=scope.getByRole('combobox',{name:label,exact:true});
    await input.click();await input.fill(search);
    await scope.getByRole('option',{name:option}).click();
    return input;
  };
  await page.goto(origin+'/departments/operations');
  await settle();
  const settings=page.locator('details.engine-card');
  await settings.locator('summary').first().click();
  await settings.getByLabel('Empresa e CNPJ').selectOption(fixture.id);
  await settings.getByLabel('Empregador').selectOption(employerId);
  await settings.getByLabel('Sócio (matrícula)').selectOption(partnerId);
  await pickFrom(settings,'Pacote de folha','teste','Pacote TESTE-DP');
  await settings.locator('summary').last().click();
  await pickFrom(settings,'Despesa de remuneração','salarios','TESTE-CONTABIL · Salários');
  assert.equal(await (await pickFrom(settings,'Município do ISS','sao paulo sp','São Paulo/SP')).inputValue(),'São Paulo/SP');
  await settings.getByRole('button',{name:'Configurar automaticamente'}).click();
  const setup=page.getByRole('dialog',{name:'Configurar automaticamente'});
  await setup.getByText('NF-e 2 de 10/09/2026',{exact:false}).first().waitFor();
  assert.equal(await setup.getByText('Já configurado').count(),1);
  assert.equal(await setup.getByRole('checkbox',{name:'Usar Pacote fiscal'}).isChecked(),true);
  await setup.getByRole('checkbox',{name:'Usar UF do livro eletrônico'}).uncheck();
  await setup.getByRole('button',{name:'Confirmar e salvar (1)'}).click();
  await setup.waitFor({state:'detached'});
  assert.deepEqual([fixture.preferences.fiscalPack,fixture.preferences.regimeCode,fixture.preferences.jurisdictionCode,fixture.preferences.issCity,fixture.preferences.electronicBookState],
    ['TESTE-FISCAL','SIMPLES','BR','3550308',undefined]);
  await pickFrom(settings,'Tributo para lote validado','ibs','IBS');
  const selectAction=page.getByRole('combobox',{name:'Processo',exact:true});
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
  assert.equal(fixture.revision,3);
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
  current='Formulário aberto pelo painel';
  const dashboardUrl=api+'/tenants/current/department-dashboard/fiscal';
  const batch='10000000-0000-4000-8000-000000000007';
  const other={...fixture,id:'10000000-0000-4000-8000-000000000008',name:'Outra empresa'};
  const companies=[fixture,other];
  const bodies=[];
  await page.route(dashboardUrl,async route=>{
    const input=route.request().postDataJSON();
    bodies.push(input);
    const company=companies.find(c=>c.id===input.establishmentId)??fixture;
    await route.fulfill({json:{companies,company,competence:input.competence,fiscal:{
      taxes:[{code:'IBS',tax:'4500',base:'100000',credits:'0',batch,status:'preview'}],
      gross:'100000',pack:'EXEMPLO',regime:'GENERAL',jurisdictionType:'FEDERAL',jurisdictionCode:'BR',notices:[],batches:1,validated:1,documents:1,closed:false
    }}});
  });
  await page.goto(origin+'/departments/operations?module=fiscal');
  await settle();
  const companySelect=page.getByRole('combobox',{name:'Empresa',exact:true});
  await companySelect.selectOption(other.id);
  await page.getByRole('button',{name:'Conferir apuração'}).waitFor();
  assert.equal(bodies.at(-1).establishmentId,other.id);
  await companySelect.selectOption(fixture.id);
  await page.getByRole('button',{name:'Conferir apuração'}).click();
  await page.locator('.engine-fields').waitFor();
  assert.equal(await page.locator('.engine-fields').getByLabel('Pacote de regras').inputValue(),'EXEMPLO');
  assert.equal(await page.locator('[data-action=execute]').evaluate(button=>getComputedStyle(button).color),'rgb(255, 255, 255)');
  assert.equal(await page.locator('.engine-fields').getByLabel('Tributo do pacote').inputValue(),'IBS');
  assert.ok(await page.locator('.engine-fields input').evaluateAll((all,id)=>all.some(el=>el.value===id),batch));
  await page.getByRole('button',{name:'Cancelar edição'}).click();
  await page.getByRole('button',{name:'Configurações de cálculo'}).click();
  await page.locator('summary').filter({hasText:fixture.name}).waitFor();
  assert.equal(fixture.revision,3);
  await page.getByText('Pacote fiscal',{exact:true}).waitFor();
  assert.equal(await page.getByText('Folha e pró-labore',{exact:true}).count(),0);
  await page.unroute(dashboardUrl);
  current='Rotinas de Pessoal com cadastros isolados';
  const payrollRoute=api+'/tenants/current/department-dashboard/payroll?*';
  const personId='10000000-0000-4000-8000-000000000009';
  const payrollBase=api+'/tenants/current/engines/payroll/';
  const staff=[{id:personId,code:'MAT-01',employer:'Empresa A',employerId,category:'CLT',admission:'2020-01-01',termination:null,salary:'300000',status:'active'}];
  await page.route(payrollRoute,route=>route.fulfill({json:{companies:[fixture],company:fixture,
    competence:new URL(route.request().url()).searchParams.get('competence'),staff,employers:[{id:employerId,code:'Empresa A',status:'active'}],runs:[]}}));
  const leaveRoute=api+'/tenants/current/department-dashboard/leaves?*';
  await page.route(leaveRoute,route=>{
    const month=new URL(route.request().url()).searchParams.get('competence');
    return route.fulfill({json:[{id:'leave01',employer:'Empresa A',code:'MAT-01',type:'UNPAID',
      start:month+'-04',finish:month+'-06',days:3,status:'approved'}]});
  });
  const posted=[];
  const saveMock=route=>{posted.push(route.request().postDataJSON());return route.fulfill({json:{status:'requires_review'}});};
  const mutations=['special-runs/calculate','calculate','employers/'+employerId+'/employees'];
  for(const path of mutations)await page.route(payrollBase+path,saveMock);
  await page.goto(origin+'/departments/operations?module=payroll');
  await settle();
  const routines=page.getByRole('navigation',{name:'Rotinas de Pessoal'});
  const section=async name=>routines.getByRole('button',{name,exact:true}).click();
  await section('Férias e afastamentos');
  const calendar=page.locator('summary').filter({hasText:'3 sem remuneração'});
  await calendar.click();
  await page.getByText('4 a 6 · Licença sem remuneração',{exact:true}).waitFor();
  const confirmForm=async()=>{
    await page.locator('[data-action="execute"]').click();
    await page.getByRole('heading',{name:'Resultado da operação'}).waitFor();
    assert.ok(await page.locator('[data-action="execute"]').isDisabled());
    await page.getByRole('button',{name:'Voltar à rotina',exact:true}).click();
    await page.getByRole('button',{name:'Atualizar',exact:true}).waitFor();
    await page.waitForLoadState('networkidle');
  };
  for(const [name,label,runType,installment] of [
    ['Férias e afastamentos','Calcular férias','VACATION'],['13º salário','Calcular 1ª parcela','THIRTEENTH','ADVANCE'],
    ['13º salário','Calcular quitação','THIRTEENTH','FINAL'],['Rescisão','Calcular rescisão','TERMINATION']]){
    await section(name);
    await page.getByRole('button',{name:label,exact:true}).click();
    await page.locator('.engine-fields').getByRole('combobox',{name:'Colaborador',exact:true}).selectOption(personId);
    await confirmForm();
    const body=posted.at(-1);
    assert.equal(body.runType,runType);assert.equal(body.employerId,employerId);
    assert.equal(body.employees[0].employeeId,personId);
    assert.equal(body.competence,await page.getByLabel('Competência',{exact:true}).inputValue());
    if(installment)assert.equal(body.employees[0].installment,installment);
  }
  await section('Adiantamento salarial');
  await page.getByLabel('Percentual (%)',{exact:true}).fill('40');
  await page.getByLabel('Já paguei este valor ao funcionário').check();
  await page.getByRole('button',{name:'Levar desconto à folha'}).click();
  await confirmForm();
  assert.equal(posted.at(-1).employees[0].advancePaidCents,'120000');
  await section('Funcionários e admissão');
  await page.getByRole('button',{name:'Admitir funcionário',exact:true}).click();
  const admission=page.locator('.engine-fields');
  assert.equal(await admission.getByRole('combobox',{name:'Empregador'}).inputValue(),employerId);
  await admission.getByLabel('Matrícula').fill('Teste');
  await admission.getByLabel('Nome completo').fill('Colaborador de teste');
  await admission.getByLabel('CPF').fill('52998224725');
  await confirmForm();
  assert.equal(posted.at(-1).employeeCode,'Teste');
  assert.equal(posted.length,6);
  const csv=(name,text)=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
  const upload=async(files)=>{
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('.engine-fields input[type=file]').setInputFiles(files);
    await page.getByRole('status').filter({hasText:'registro(s) preparados'}).waitFor();
  };
  await section('Folha mensal');
  await page.getByRole('button',{name:'Calcular folha mensal',exact:true}).click();
  const month=await page.getByLabel('Competência',{exact:true}).inputValue();
  const payrollHeader='cnpj;competencia;matricula;dependentes;adiantamento;rubrica;quantidade;valor';
  const personRow=fixture.cnpj+';'+month+';MAT-01;1;28,50;';
  await page.getByRole('button',{name:'Preencher vínculos pendentes (1)'}).waitFor();
  await upload([csv('a.csv',payrollHeader+'\n'+personRow+'EXTRA;2;5,50'),csv('b.csv',payrollHeader+'\n'+personRow+'BONUS;;20')]);
  await confirmForm();
  const scheduled=posted.at(-1).employees;
  assert.equal(scheduled.length,1);
  assert.equal(scheduled[0].employeeId,personId);
  assert.equal(scheduled[0].advancePaidCents,'2850');
  assert.equal(scheduled[0].events[0].unitRateCents,'550');
  assert.equal(scheduled[0].events[1].valueCents,'2000');
  console.log('Movimentos de folha em dois CSVs agrupados por matrícula OK');
  await page.getByRole('button',{name:'Configurações de cálculo',exact:true}).click();
  await page.getByText('Folha e pró-labore',{exact:true}).waitFor();
  assert.equal(await page.getByText('Pacote fiscal',{exact:true}).count(),0);
  for(const path of mutations)await page.unroute(payrollBase+path);
  await page.unroute(payrollRoute);
  await page.unroute(leaveRoute);
  console.log('Admissão, férias, parcelas de 13º, rescisão e desconto de adiantamento na folha OK');

  current='Revisão de origens, demonstrações e conciliação';
  const dashboardApi=api+'/tenants/current/department-dashboard/';
  const statementId='10000000-0000-4000-8000-000000000010',attemptId='10000000-0000-4000-8000-000000000011';
  const mapping=[{lineCode:'SERV',lineType:'DETAIL',label:'Serviços de teste',accountCodes:['1.01']}];
  const mocked={
    statements:[{id:statementId,type:'INCOME_STATEMENT',start:'2026-01',stale:true,difference:'50000',
      status:'approved',total:'100000',mapping,lines:[]}],
    reconciliations:[{id:attemptId,account:'1.01',status:'requires_review',stale:false,outcome:'REQUIRES_REVIEW',difference:'-1000'}],
    'posting-sources':[{id:personId,kind:'PAYROLL_RUN',label:'Mensal de teste',amount:'10000'}]
  };
  for(const [path,json] of Object.entries(mocked))await page.route(dashboardApi+path+'?*',route=>route.fulfill({json}));
  await page.route(dashboardApi+'accounting?*',route=>route.fulfill({json:{companies:[fixture],company:fixture,competence:'2026-09',
    accounting:{posted:1,pending:0,closed:false,entries:[],sources:{payroll:true,fiscal:true},accounts:[{code:'1.01',name:'Banco',debit:'10000',credit:'0'}]},
    ledger:[{code:'1.01',number:'001',reference:'REF-01',description:'Movimento teste',debit:'10000',credit:'0',date:'2026-09-01'}]}}));
  const accountingApi=api+'/tenants/current/engines/accounting/';
  const simulated=['reconciliations/calculate','statements/calculate','journals/validate'];
  await page.route(accountingApi+'chart-of-accounts',route=>route.fulfill({json:['1.01','3.01'].map(accountCode=>({
    accountCode,accountName:accountCode,active:true,accountType:'ASSET',normalSide:'DEBIT'
  }))}));
  for(const path of simulated)await page.route(accountingApi+path,saveMock);
  await page.goto(origin+'/departments/operations?module=accounting&competence=2026-09');
  await settle();
  await page.getByRole('navigation',{name:'Rotinas de Contábil'}).getByRole('button',{name:'Lançamentos',exact:true}).click();
  await page.getByRole('button',{name:'Validar lançamento',exact:true}).click();
  const lineStart=fixture.cnpj+';2026-09;';
  const journalHeader='cnpj;competencia;conta;debito;credito\n';
  await upload([csv('diario.csv',journalHeader+lineStart+'1.01;100;\n'+lineStart+'3.01;;100')]);
  await page.locator('.engine-fields').getByLabel(/Descrição|Histórico/).first().fill('Teste de importação');
  await confirmForm();
  assert.equal(posted.at(-1).lines[0].debitCents,'10000');
  assert.equal(posted.at(-1).lines[1].creditCents,'10000');
  const close=page.getByRole('navigation',{name:'Rotinas de Contábil'}).getByRole('button',{name:'Revisão e fechamento',exact:true});
  await close.click();
  await page.getByRole('link',{name:'Conferir e fechar o Fiscal'}).waitFor();
  await page.getByRole('link',{name:'Conferir e fechar a folha'}).waitFor();
  await page.getByRole('button',{name:/Integrar Mensal de teste/}).click();
  const fields=page.locator('.engine-fields');
  assert.equal(await fields.getByRole('combobox',{name:'Registro'}).inputValue(),personId);
  await page.getByRole('button',{name:'Cancelar edição'}).click();
  await close.click();
  await page.getByText(/Desatualizada.*500,00/).first().waitFor();
  await page.getByRole('button',{name:'Gerar nova versão'}).click();
  await confirmForm();
  assert.deepEqual(posted.at(-1).mapping,mapping);
  assert.equal(posted.at(-1).periodStart,'2026-01');
  await close.click();
  await page.getByRole('button',{name:'Substituir',exact:true}).click();
  assert.equal(await fields.getByRole('combobox',{name:'Tentativa a substituir'}).inputValue(),attemptId);
  assert.equal(await fields.getByRole('combobox',{name:'Código da conta'}).inputValue(),'1.01');
  await page.getByText(/Ref. REF-01/).waitFor();
  assert.ok(await page.locator('[data-action="execute"]').isDisabled());
  await fields.getByLabel('Motivo',{exact:true}).fill('Revisão de teste');
  await upload([csv('extrato.csv','cnpj;competencia;conta;id;data;valor;referencia\n'+lineStart+'1.01;extrato-01;2026-09-01;100;REF-01')]);
  assert.equal(await fields.getByLabel('Identificador',{exact:true}).inputValue(),'extrato-01');
  await fields.getByLabel('Referência',{exact:true}).fill('REF-01');
  await fields.locator('input[inputmode="decimal"]').fill('100,00');
  await fields.getByLabel('Motivo',{exact:true}).focus();
  await page.getByText(/Razão.*100,00.*Diferença.*0,00/).first().waitFor();
  await confirmForm();
  assert.equal(posted.at(-1).replacesExecutionId,attemptId);
  assert.equal(posted.at(-1).accountCode,'1.01');
  assert.equal(posted.at(-1).bank[0].amountCents,'10000');
  assert.ok(!('ledger' in posted.at(-1)));
  await page.unroute(accountingApi+'chart-of-accounts');
  for(const path of simulated)await page.unroute(accountingApi+path);
  for(const path of [...Object.keys(mocked),'accounting'])await page.unroute(dashboardApi+path+'?*');
  console.log('Calendário de licenças, fechamento, origens, revisão de DRE e conciliação OK');
  await page.goto(origin+'/inicio');
  await mainNav.waitFor();
  await page.unroute(endpoint);
  console.log('Interface OK com empresa simulada, gravação, alteração e reaplicação de pró-labore');
  assert.ok(requests.includes('/me'),'O teste não acessou a identidade da API');
  await page.goto(origin+'/inicio');
  await page.getByRole('button',{name:'Sair',exact:true}).click();
  await page.getByRole('link',{name:'Entrar',exact:true}).waitFor();
  console.log('Logout OK');
  console.log(routes.length, 'rotas,',requests.length,'requisições,',errors.size,'falhas');
  for(const err of errors) console.error(err);
  if(errors.size) process.exitCode=1;
} finally {
  await browser.close();
}
