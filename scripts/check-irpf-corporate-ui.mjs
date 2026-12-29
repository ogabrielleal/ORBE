// IRPF rules form and lists of the corporate processes. Every record and rate here is fictitious and nothing is saved.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
process.loadEnvFile(new URL('../.env',import.meta.url));
const origin='http://localhost:3000',api='http://localhost:3001/api/v1/tenants/current/';
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
const page=await browser.newPage({locale:'pt-BR',viewport:{width:1440,height:900}});
page.setDefaultTimeout(10000);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const checklist=[{requirementCode:'ATO',description:'Ato assinado',validated:false}];
const item=(n,status)=>({id:id(n),establishmentId:id(10),caseCode:'SOC-'+n,caseType:'ALTERACAO_CONTRATUAL',openedAt:'2026-12-01',status,checklist});
const saved={establishments:[{id:id(10),legalName:'Empresa fictícia',cnpj:'00000000000100',status:'active'}],
  'engines/corporate/cases':[item(1,'pending_documents'),item(2,'closed'),item(3,'ready_review')],
  ['engines/corporate/cases/'+id(1)+'/documents']:[{documentId:id(51),fileName:'ato.pdf',requirementCode:'ATO',status:'received'},{documentId:id(52),fileName:null,requirementCode:'ATO',status:'validated'}],
  ['engines/corporate/cases/'+id(3)+'/documents']:[],
  'engines/rules/packs':[{code:'SOC',name:'Regras societárias',departmentCode:'CORPORATE',versionStatus:'active'}],
  documents:[{id:id(51),fileName:'ato.pdf',status:'active',departmentCode:'CORPORATE',uploadedAt:'2026-12-20T12:00:00Z'},{id:id(53),fileName:'nota.xml',status:'active',departmentCode:'FISCAL',uploadedAt:'2026-12-20T12:00:00Z'}],
  'expansion/irpf/rule-versions':[{id:id(70),taxYear:2025,versionNumber:1,status:'draft',createdAt:'2026-12-01T12:00:00Z',sourceReferences:[{title:'Fonte fictícia',url:'https://example.invalid/a',checkedAt:'2026-12-01'}],
    rules:{simplifiedDeductionRateBps:2000,simplifiedDeductionCapCents:'50000',brackets:[{upToCents:'100000',rateBps:0,deductionCents:'0'},{upToCents:null,rateBps:1000,deductionCents:'10000'}]}}]};
const sent=[],errors=[];
let blocked=false;
page.on('pageerror',e=>errors.push(e.message));
const button=name=>page.getByRole('button',{name,exact:true}),box=name=>page.getByRole('combobox',{name,exact:true});
async function choose(name,search,option){await box(name).fill(search);await page.getByRole('option',{name:option}).click();}
const run=()=>page.locator('[data-action=execute]').click();
async function until(count){for(let i=0;i<50&&sent.length<count;i++)await page.waitForTimeout(100);assert.equal(sent.length,count);return sent.at(-1);}
const process_=view=>page.goto(origin+'/departments/operations?view='+view);
try{
  await page.goto(origin+'/inicio');
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await button('Sair').waitFor();
  await page.route(api+'**',route=>{
    const req=route.request(),path=req.url().slice(api.length).split('?')[0];
    if(req.method()!=='GET'){sent.push({path,body:req.postDataJSON()});return route.fulfill({json:{id:id(90),status:'ok'}});}
    if(blocked)return route.fulfill({status:403,json:{message:'Sem permissão.'}});
    return route.fulfill({json:saved[path]??[]});
  });

  await process_('corporateReview');
  assert.equal(await box('Documento do processo').isDisabled(),true);
  await box('Processo societário').click();
  await page.getByRole('option',{name:/SOC-1 · Empresa fictícia/}).waitFor();
  assert.equal(await page.getByRole('option',{name:/SOC-2/}).count(),0,'processo encerrado não aceita revisão');
  await page.getByRole('option',{name:/SOC-3/}).click();
  await page.getByText(/antes de revisar/).waitFor();
  await choose('Processo societário','soc-1',/SOC-1/);
  await box('Documento do processo').click();
  await page.getByRole('option',{name:/Documento restrito/}).waitFor();
  await page.getByRole('option',{name:/ato\.pdf.*Ato assinado/}).click();
  assert.deepEqual(await page.getByLabel('Decisão').locator('option').allInnerTexts(),['Validado','Rejeitado']);
  await run();
  assert.deepEqual(await until(1),{path:'engines/corporate/cases/'+id(1)+'/documents/'+id(51)+'/review',body:{decision:'validated',notes:''}});
  console.log('Revisão OK: processo e documento pelo nome');

  await process_('corporateDocument');
  await choose('Processo societário','soc-1',/SOC-1/);
  await run();
  await page.getByText('Escolha a exigência e o documento.').waitFor();
  await choose('Exigência','ato',/Ato assinado/);
  await box('Documento').click();
  assert.equal(await page.getByRole('option',{name:/nota\.xml/}).count(),0,'documento de outro departamento');
  await page.getByRole('option',{name:/ato\.pdf/}).click();
  await run();
  assert.deepEqual((await until(2)).body,{requirementCode:'ATO',documentId:id(51)});

  await process_('corporateValidate');
  await run();
  await page.getByText('Escolha a empresa do processo.').waitFor();
  await choose('Empresa','fict',/Empresa fictícia/);
  await choose('Pacote de regras','societ',/Regras societárias/);
  await run();
  const opened=await until(3);
  assert.deepEqual([opened.body.establishmentId,opened.body.rulePackCode],[id(10),'SOC']);
  await process_('corporateTransition');
  assert.ok(!(await page.getByLabel('Situação',{exact:true}).locator('option').allInnerTexts()).some(t=>/_|^[a-z]/.test(t)));
  blocked=true;
  await process_('corporateReview');
  await box('Processo societário').fill(id(1));await box('Processo societário').press('Tab');
  await box('Documento do processo').fill(id(51));await box('Documento do processo').press('Tab');
  await run();
  assert.equal((await until(4)).path,'engines/corporate/cases/'+id(1)+'/documents/'+id(51)+'/review');
  blocked=false;
  console.log('Societário OK: anexo, abertura e identificador digitado sem acesso às listas');

  await page.goto(origin+'/expansion?view=rules');
  await button('Abrir detalhes de IRPF 2025 · versão 1').click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('cell',{name:'R$ 1.000,00'}).waitFor();
  await dialog.getByRole('cell',{name:'10%'}).waitFor();
  await dialog.getByRole('link',{name:/Fonte fictícia · conferida em 01\/12\/2026/}).waitFor();
  await dialog.getByRole('button',{name:'Usar como base'}).click();
  assert.equal(await page.getByLabel('Desconto simplificado (%)').inputValue(),'20');
  const first=page.getByRole('group',{name:'Fonte 1'});
  assert.equal(await first.getByLabel('Conferida em').inputValue(),'');
  await button('Criar versão em rascunho').click();
  await page.getByText(/Fonte 1: informe título/).waitFor();
  await first.getByLabel('Conferida em').fill('2026-12-02');
  await page.getByLabel('Ano-calendário').fill('2026');
  await button('Adicionar faixa').click();
  await page.getByRole('group',{name:'Faixa 2'}).getByLabel('Base até (R$)').fill('2.000,00');
  const third=page.getByRole('group',{name:'Faixa 3'});
  assert.equal(await third.getByLabel('Base até (R$)').isDisabled(),true);
  await third.getByLabel('Alíquota (%)').fill('27,5');await third.getByLabel('Parcela a deduzir (R$)').fill('45');
  await page.getByText(/Faixa 3: pela tabela, a parcela a deduzir seria R\$ 450,00/).waitFor();
  await third.getByLabel('Parcela a deduzir (R$)').fill('450');
  assert.equal(await page.getByText(/pela tabela/).count(),0);
  await button('Criar versão em rascunho').click();
  assert.deepEqual((await until(5)).body,{taxYear:2026,rules:{simplifiedDeductionRateBps:2000,simplifiedDeductionCapCents:'50000',brackets:[{upToCents:'100000',rateBps:0,deductionCents:'0'},
    {upToCents:'200000',rateBps:1000,deductionCents:'10000'},{upToCents:null,rateBps:2750,deductionCents:'45000'}]},sourceReferences:[{title:'Fonte fictícia',url:'https://example.invalid/a',checkedAt:'2026-12-02'}]});
  console.log('Regras de IRPF OK: faixas em reais, aviso de coerência e versão usada como base');

  await page.setViewportSize({width:375,height:812});
  for(const path of ['/expansion?view=rules','/departments/operations?view=corporateReview']){
    await page.goto(origin+path);
    if(path.includes('rules'))await page.getByText('Cadastrar versão de regras').click();else await box('Processo societário').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path);
  }
  assert.deepEqual(errors,[]);
  console.log('IRPF e Societário OK, inclusive em tela pequena');
}finally{await browser.close();}
