// Lists and row editors of Administration, client finance and Technology. Every record here is fictitious and nothing is saved.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
process.loadEnvFile(new URL('../.env',import.meta.url));
const origin='http://localhost:3000',api='http://localhost:3001/api/v1/';
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
const page=await browser.newPage({locale:'pt-BR',viewport:{width:1440,height:900}});
page.setDefaultTimeout(10000);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const people=[{id:id(1),fullName:'Pessoa Um',email:'um@example.invalid',status:'active',roles:['orbe-analyst'],departments:['FISCAL']},
  {id:id(2),fullName:'Pessoa Dois',email:'dois@example.invalid',status:'active',roles:['partner-admin'],departments:['ALL']}];
const company={id:id(10),legalName:'Empresa fictícia',cnpj:'00000000000100',taxRegimeCode:'SIMPLES',status:'active'};
const bill=(n,status,cents)=>({id:id(n),payeeName:'Fornecedor '+n,description:'Compra',dueDate:'2026-12-30',amountCents:cents,remainingCents:cents,status});
const project={id:id(20),title:'Implantação fictícia',project_code:'P1',status:'pilot'};
const saved={'GET crm/leads':[{id:id(30),companyName:'Interessado A'}],'GET crm/opportunities':[{id:id(31),title:'Contrato mensal',stage:'proposal',lead_id:id(30),companyName:'Interessado A'},{id:id(32),title:'De outro lead',stage:'won',lead_id:id(99)}],
  'GET contracts':[],'GET services':[{code:'FISCAL',name:'Fiscal',departmentCode:'FISCAL'}],'GET client-accounts':[{id:id(11),legalName:'Conta fictícia',status:'active'}],'GET establishments':[company],
  'GET memberships':people,'GET memberships/invitations':[{id:id(40),fullName:'Convidado',email:'c@example.invalid',status:'pending'}],
  'GET onboarding/projects':[project],'GET onboarding/go-live-approvals':[{id:id(21),title:project.title,requestedAt:'2026-12-01T12:00:00Z'}],
  ['GET onboarding/projects/'+project.id+'/checklist']:[{id:id(22),title:'Receber documentos',departmentCode:'FISCAL',status:'in_progress',assignedUserId:id(2),dueAt:'2027-01-15',evidenceDocumentId:id(50),notes:'Aguardar'}],
  ['GET onboarding/projects/'+project.id+'/migration-batches']:[{id:id(23),entityType:'employees',fileName:'colaboradores.csv',status:'failed',totalRows:3,validRows:2,invalidRows:1,errorReport:['Linha 2']}],
  'GET documents':[{id:id(50),fileName:'comprovante.pdf',status:'active',uploadedAt:'2026-12-20T12:00:00Z'}],
  ['GET establishments/'+company.id+'/tax-profile']:[{tax_regime_code:'SIMPLES',cnaes:['6201501'],state_registrations:[{uf:'SP',numero:'1'}],municipal_registrations:[],effective_from:'2026-01-01',effective_to:null}],
  'GET settings':{timezone:'America/Sao_Paulo',locale:'pt-BR',whiteLabelEnabled:true,portalName:'Portal atual',portalDomain:null,displayName:'Escritório',primaryColor:'#112233',accentColor:'#445566',settings:{interno:{a:1}}},
  'GET support-grants':[{id:id(60),fullName:'Pessoa Dois',expiresAt:'2027-01-10T12:00:00Z'}],'GET company-lookup':{enabled:false},
  'GET expansion/bpo/dashboard':{},'GET expansion/bpo/payables':[bill(71,'approved','10050'),bill(72,'overdue','20000'),bill(73,'pending_approval','99900')],
  'GET expansion/bpo/receivables':[],'GET expansion/bpo/bank-accounts':[],'GET expansion/bpo/bank-transactions':[],'GET expansion/bpo/payment-batches':[],['GET expansion/bpo/payment-batches/'+id(90)]:{items:[]},'GET expansion/bpo/cash-forecasts':[],
  'GET expansion/dashboard':{},'GET expansion/engagements':[]};
const platform={'admin/platform/users':people,'admin/platform/tenants':[],'platform/technology/bi/dashboard':{},'platform/technology/bi/dashboards':[],'platform/technology/bi/report-runs':[],
  'platform/technology/bi/reports':[{id:id(80),code:'orbe.platform.summary',name:'Resumo cadastrado'}],'platform/technology/notifications/inbox':[],'platform/technology/dashboard':{},
  'admin/platform/integration-settings':[],'admin/platform/service-inquiries':[]};
const sent=[],unknown=new Set(),errors=[];
let blocked=false,failing=false;
page.on('pageerror',e=>errors.push(e.message));
const button=name=>page.getByRole('button',{name,exact:true}),box=name=>page.getByRole('combobox',{name:new RegExp('^'+name)});
async function choose(name,search,option){
  await box(name).fill(search);
  await page.getByRole('option',{name:option}).first().click();
}
async function visit(path){await page.goto(origin+path);await page.waitForLoadState('networkidle');await page.locator('main h1').first().waitFor();}
const save=async()=>{const n=sent.length;await page.locator('.foundation-form button[type=submit]').click();
  for(let i=0;i<50&&sent.length===n;i++)await page.waitForTimeout(100);
  assert.equal(sent.length,n+1,'nada foi enviado: '+await page.locator('.foundation-form :invalid').evaluateAll(x=>x.map(i=>i.name||i.id).join()));await page.locator('.foundation-alert.success').waitFor();return sent.at(-1);};
try{
  await page.goto(origin+'/inicio');
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await button('Sair').waitFor();
  await page.route(api+'**',async route=>{
    const req=route.request(),path=req.url().slice(api.length).split('?')[0],local=path.replace('tenants/current/','');
    if(req.method()!=='GET'){
      sent.push({path:local,method:req.method(),body:req.postDataJSON()});
      if(failing)return route.fulfill({status:409,json:{message:'Recusado no teste.'}});
      return route.fulfill({json:{id:id(90),...(local==='memberships/invitations'?{invitationToken:'convite-ficticio'}:{})}});
    }
    if(blocked&&local==='documents')return route.fulfill({status:403,json:{message:'Sem permissão.'}});
    if(Object.hasOwn(platform,path))return route.fulfill({json:platform[path]});
    if(Object.hasOwn(saved,'GET '+local))return route.fulfill({json:saved['GET '+local]});
    if(path.startsWith('tenants/current/')){unknown.add(local);return route.fulfill({json:[]});}
    return route.continue();
  });

  await visit('/admin/foundation?view=CRM');
  await button('Criar proposta').click();
  await page.getByLabel(/^Lead/).selectOption(id(30));
  await box('Oportunidade').click();
  assert.deepEqual(await page.getByRole('option').allInnerTexts().then(t=>t.filter(x=>/Contrato|outro/.test(x)).length),1);
  await page.getByRole('option',{name:/Contrato mensal/}).click();
  await page.getByLabel(/^Número da proposta/).fill('PR-1');
  const scope=page.getByRole('group',{name:'Escopo'});
  await scope.getByRole('button',{name:'Adicionar linha'}).click();
  await scope.getByLabel('Item').fill('Folha');await scope.getByLabel('Detalhe').fill('Até 10 colaboradores');
  await scope.getByRole('button',{name:'Adicionar linha'}).click();
  await scope.getByLabel('Item').nth(1).fill('Folha');
  await scope.getByRole('alert').first().waitFor();
  await page.locator('.foundation-form button[type=submit]').click();
  assert.equal(sent.length,0,'nome repetido foi enviado');
  await scope.getByRole('button',{name:'Remover Folha'}).nth(1).click();
  const exclusions=page.getByRole('group',{name:'Exclusões'});
  await exclusions.getByRole('button',{name:'Adicionar'}).click();
  await exclusions.getByLabel('Exclusão 1',{exact:true}).fill('Auditoria');
  let r=await save();
  assert.deepEqual([r.body.opportunityId,r.body.scope,r.body.exclusions],[id(31),{Folha:'Até 10 colaboradores'},['Auditoria']]);
  console.log('Comercial OK: oportunidade do lead e escopo em linhas');

  await visit('/admin/foundation?view=Contratos');
  await page.getByLabel(/^Número do contrato/).fill('C-1');
  await choose('Conta do cliente','conta',/Conta fictícia/);
  await page.getByLabel(/^Prazo padrão de atendimento/).fill('48');
  await page.getByLabel(/^Modelo de cobrança/).selectOption({label:'Por colaborador'});
  r=await save();
  assert.deepEqual([r.body.slaPolicy,r.body.pricingModel,r.body.clientAccountId],[{defaultHours:48},'per_employee',id(11)]);
  console.log('Contrato OK: prazo em horas');

  await visit('/admin/foundation?view=Onboarding');
  await button('Atualizar checklist').click();
  assert.equal(await box('Item do checklist').isDisabled(),true);
  await page.locator('.foundation-form [name=projectId]').selectOption(project.id);
  await choose('Item do checklist','receber',/Receber documentos/);
  assert.match(await box('Responsável pelo item').inputValue(),/Pessoa Dois/);
  assert.equal(await box('Comprovante').inputValue(),'comprovante.pdf');
  await page.locator('.foundation-form [name=status]').selectOption({label:'Concluído'});
  r=await save();
  assert.deepEqual([r.path,r.body],['onboarding/checklist/'+id(22),{status:'completed',assignedUserId:id(2),dueAt:'2027-01-15',evidenceDocumentId:id(50),notes:'Aguardar'}]);
  await button('Atualizar lote').click();
  await page.locator('.foundation-form [name=projectId]').selectOption(project.id);
  await choose('Lote de migração','colab',/colaboradores/);
  assert.equal(await page.getByLabel('Erro 1',{exact:true}).inputValue(),'Linha 2');
  await button('Decidir Go-live').click();
  await choose('Pedido de Go-live','implan',/Implantação/);
  await page.getByLabel(/^Decisão/).selectOption({label:'Aprovar'});
  r=await save();
  assert.deepEqual([r.path,r.body.decision],['onboarding/go-live-approvals/'+id(21)+'/decision','approved']);
  console.log('Implantação OK: valores salvos mantidos');

  await visit('/admin/foundation?view=Carteira');
  await button('Perfil fiscal').click();
  await page.locator('.foundation-form [name=establishmentId]').selectOption(company.id);
  await page.getByText('Perfil salvo carregado.',{exact:false}).waitFor();
  await page.getByRole('group',{name:'CNAEs'}).getByText(/6201-5\/01/).waitFor();
  await choose('Adicionar CNAE','contabilidade',/6920/);
  r=await save();
  assert.equal(r.body.cnaes.length,2);assert.equal(r.body.cnaes[0],'6201501');
  assert.deepEqual([r.body.stateRegistrations,r.body.effectiveFrom,r.body.taxRegimeCode],[[{uf:'SP',numero:'1'}],'2026-01-01','SIMPLES']);
  console.log('Perfil fiscal OK: CNAE por busca e registro anterior mantido');

  await visit('/admin/foundation?view=Usu%C3%A1rios');
  await button('Revogar papel').click();
  await choose('Usuário','um@',/Pessoa Um/);
  assert.deepEqual(await page.locator('.foundation-form [name=roleCode]').locator('option').allInnerTexts(),['Selecione','Análise']);
  await page.locator('.foundation-form [name=roleCode]').selectOption('orbe-analyst');await page.locator('.foundation-form [name=departmentCode]').selectOption('FISCAL');
  r=await save();
  assert.deepEqual([r.path,r.body],['memberships/'+id(1)+'/roles/revoke',{roleCode:'orbe-analyst',departmentCode:'FISCAL'}]);

  await button('Convidar usuário').click();
  await page.locator('.foundation-form [name=email]').fill('novo@example.invalid');
  await page.locator('.foundation-form [name=fullName]').fill('Pessoa Nova');
  await page.locator('.foundation-form [name=roleCode]').selectOption('orbe-analyst');
  r=await save();
  assert.equal(r.path,'memberships/invitations');
  // The token is shown once: a general message must not take its place.
  assert.match(await page.locator('.foundation-alert.success').innerText(),/convite-ficticio/);

  await visit('/admin/foundation?view=Configura%C3%A7%C3%B5es');
  await page.waitForFunction(()=>document.querySelector('.foundation-form [name=portalName]')?.value==='Portal atual');
  await page.locator('[name=portalName]').fill('Portal novo');
  r=await save();
  assert.deepEqual([r.body.portalName,r.body.displayName,r.body.primaryColor,r.body.whiteLabelEnabled,r.body.settings],['Portal novo','Escritório','#112233',true,{interno:{a:1}}]);
  console.log('Usuários e configurações OK');

  await visit('/admin/foundation?view=Parceiros');
  if(await button('Revogar suporte').count()){
    await button('Revogar suporte').click();
    await choose('Autorização de suporte','pessoa',/Pessoa Dois/);
    r=await save();assert.equal(r.path,'admin/platform/support-grants/'+id(60)+'/revoke');
    console.log('Suporte OK');
  }

  await visit('/expansion?view=bpo');
  await page.getByLabel('Empresa da carteira').selectOption(company.id);
  await page.locator('#batch-form summary').click();
  const batch=page.getByRole('group',{name:'Contas disponíveis'});
  assert.equal(await batch.getByRole('checkbox').count(),3);
  await batch.getByRole('checkbox',{name:'Selecionar todas'}).check();
  await batch.getByText(/2 de 2 · Total R\$\s300,50/).waitFor();
  await batch.getByRole('checkbox',{name:/Fornecedor 72/}).uncheck();
  await button('Criar lote').click();
  await page.getByText('Lote de pagamentos criado',{exact:false}).waitFor();
  assert.deepEqual(sent.at(-1).body,{establishmentId:company.id,payableIds:[id(71)]});
  await choose('Banco','itau unibanco s.a',/341/);
  await page.getByLabel('Nome da conta').fill('Conta principal');
  await button('Cadastrar conta').click();
  await page.getByText('Conta bancária mascarada cadastrada.').waitFor();
  assert.equal(sent.at(-1).body.bankCode,'341');assert.match(sent.at(-1).body.bankName,/^ITA/i);
  await page.locator('#pay-form summary').click();
  await page.locator('#pay-form').getByRole('combobox',{name:'Comprovante'}).fill('comprov');
  await page.getByRole('option',{name:/comprovante\.pdf/}).click();
  await page.getByText('Registrar conta a pagar').click();
  const payee=page.getByLabel('Fornecedor / favorecido'),add=button('Cadastrar e enviar para aprovação');
  await payee.fill('Fornecedor digitado');
  failing=true;await add.click();await page.getByText('Recusado no teste.').waitFor();
  assert.equal(await payee.inputValue(),'Fornecedor digitado');
  failing=false;await add.click();await page.getByText('Conta a pagar registrada',{exact:false}).waitFor();
  assert.equal(await payee.inputValue(),'');
  console.log('Financeiro de clientes OK: banco, comprovante, lote e texto mantido quando a gravação falha');

  blocked=true;
  await visit('/expansion?view=bpo');
  await page.locator('#pay-form summary').click();
  const typed=page.locator('#pay-form').getByRole('combobox',{name:'Comprovante'});
  await typed.fill(id(50));await typed.press('Tab');
  assert.equal(await typed.inputValue(),id(50));
  console.log('Sem acesso aos documentos: identificador digitado OK');

  await visit('/technology?view=notifications');
  await page.getByText('Enviar notificação interna').click();
  await choose('Destinatário','dois',/Pessoa Dois/);
  await page.getByLabel('Tipo de evento').fill('aviso');await page.getByLabel('Mensagem').fill('Teste');
  await button('Enfileirar notificação').click();
  await page.getByText('Operação registrada.').waitFor();
  assert.equal(sent.at(-1).body.recipientUserId,id(2));
  await visit('/technology?view=bi');
  await page.getByText('Cadastrar ou gerar relatório').click();
  await choose('Relatório cadastrado','resumo',/Resumo cadastrado/);
  await button('Gerar relatório').click();
  await page.getByText('Operação registrada.').waitFor();
  assert.equal(sent.at(-1).path,'platform/technology/bi/reports/'+id(80)+'/run');
  console.log('Tecnologia OK: destinatário e relatório pelo nome');

  await page.setViewportSize({width:375,height:812});
  for(const [path,open] of [['/admin/foundation?view=CRM','Criar proposta'],['/admin/foundation?view=Carteira','Perfil fiscal'],['/expansion?view=bpo','']]){
    await visit(path);if(open)await button(open).click();else await page.locator('#batch-form summary').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+' em tela pequena');
  }
  assert.deepEqual([...unknown],[],'consultas sem resposta simulada');
  assert.deepEqual(errors,[]);
  console.log('Formulários com listas OK, inclusive em tela pequena');
}finally{await browser.close();}
