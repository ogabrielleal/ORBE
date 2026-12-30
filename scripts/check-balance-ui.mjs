// Credit balance, opening balance, table of local rates and the review fields of a purchase in Bahia. Every record is fictitious and nothing is saved.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
process.loadEnvFile(new URL('../.env',import.meta.url));
const origin='http://localhost:3000',api='http://localhost:3001/api/v1/tenants/current/',competence='2027-02';
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
const page=await browser.newPage({locale:'pt-BR',viewport:{width:1440,height:900}});
page.setDefaultTimeout(10000);
const company={id:'00000000-0000-4000-8000-000000002009',name:'Empresa fictícia da Bahia',cnpj:'00000000000100',state:'BA',city:'2927408'};
const line={index:1,description:'Prego de aço',sku:'A1',cfop:'6101',ncm:'73170020',cst:'00',icmsCst:'00',unit:'UN',quantity:'1000',gross:'100000',operation:'COMPRA',direction:'ENTRADA',
  origin:'SP',destination:'BA',icmsBase:'100000',icms:'7000',ipiBase:'100000',ipi:'5000'};
const docs=[{type:'NFE',id:'00000000-0000-4000-8000-000000002010',key:'COMPRA-BA',number:'88',batch:'l1',issuer:'11111111000111',recipient:company.cnpj,date:competence+'-10',status:'received',
  explicit:true,eligible:true,balanced:true,xmlOrigin:true,gross:'100000',items:[line]}];
const guidance={pack:'TESTE',version:1,regime:'REAL',sources:[],rules:['ICMS','IPI','DIFAL','ANTECIPACAO'].map(tax=>({code:tax,tax,description:'',match:{operation:'COMPRA'}}))};
const balances=[{code:'ICMS',opening:'150000',debits:'100000',credits:'30000',due:'0',closing:'80000',waiting:['2027-01']},
  {code:'IPI',opening:'0',debits:'50000',credits:'20000',due:'30000',closing:'0',waiting:[]}];
const advances=[{id:'00000000-0000-4000-8000-000000002011',competence:'2027-01',batch:'l1',dueCents:'13500',payment:null}],payments=[];
const entries=[],saved=[],reviews=[],errors=[];
let preferences={openingCreditMonth:'2027-01',openingCreditICMSCents:'123456'},revision=1;
page.on('pageerror',e=>errors.push(e.message));
const visit=async path=>{await page.goto(origin+path);await page.waitForLoadState('networkidle');await page.locator('main h1').first().waitFor();};
async function checkWidth(){
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
  }
}
try{
  await page.goto(origin+'/inicio');
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
  await page.route(api+'**',async route=>{
    const req=route.request(),path=req.url().slice(api.length).split('?')[0],json=data=>route.fulfill({json:data});
    if(path==='department-dashboard/fiscal')return json({company,companies:[company],competence,guidance,documents:docs,balances,advances,
      fiscal:{gross:'100000',regime:'REAL',taxes:[],notices:[],closed:false,batches:1,validated:0,documents:1}});
    if(path==='department-dashboard/accounting')return json({company,companies:[company],competence,ledger:[],portfolio:[],accounting:{posted:0,pending:0,closed:false,entries:[],accounts:[],sources:{fiscal:false,payroll:false}}});
    if(path==='department-dashboard/posting-sources')return json(entries.length?[]:[{id:advances[0].id,kind:'ADVANCE_CREDIT',label:'Crédito da antecipação paga em 25/02/2027',amount:'13500'}]);
    if(path==='engines/accounting/chart-of-accounts')return json([['1.05','ICMS a recuperar'],['4.01','Tributos sobre compras']].map(([accountCode,accountName])=>({accountCode,accountName,active:true,accountType:'ASSET',normalSide:'DEBIT'})));
    if(path==='engines/accounting/source-postings/advance/'+advances[0].id){entries.push(req.postDataJSON());return json({journalEntry:{id:advances[0].id,status:'validated'}});}
    if(path==='calculation-defaults/options')return json({departments:['fiscal'],packs:[],accounts:[],obligations:[],categories:[]});
    if(path==='calculation-defaults'){
      if(req.method()==='PUT'){const body=req.postDataJSON();saved.push(body);preferences=body.preferences;revision++;return json({revision,preferences});}
      return json({departments:['fiscal'],offices:[{...company,regime:'REAL',revision,preferences}],employers:[],partners:[]});
    }
    if(path.startsWith('engines/fiscal/documents/')&&path.endsWith('/review')){reviews.push(req.postDataJSON());return json({decision:'validated'});}
    if(path==='engines/fiscal/assessments/'+advances[0].id+'/payment'){const body=req.postDataJSON();payments.push(body);advances[0].payment={id:'00000000-0000-4000-8000-000000002012',...body};return json({});}
    if(path.endsWith('/undo')){payments.push(req.postDataJSON());advances[0].payment=null;return json({});}
    if(req.method()!=='GET'){errors.push('Envio inesperado: '+path);return route.abort();}
    if(path.startsWith('department-dashboard/')||path.startsWith('engines/')||path.startsWith('documents'))return json([]);
    return route.continue();
  });

  await visit('/departments/operations?module=fiscal&competence='+competence+'&routine=taxes');
  const table=page.getByRole('table',{name:'Saldo com os meses anteriores'});
  await table.waitFor();
  const cells=async i=>(await table.locator('tbody tr').nth(i).locator('td').allInnerTexts()).map(t=>t.replace(/\s+/g,' ').trim());
  assert.deepEqual(await cells(0),['ICMS · provisório','R$ 1.500,00','R$ 1.000,00','R$ 300,00','R$ 0,00','R$ 800,00']);
  assert.deepEqual(await cells(1),['IPI','R$ 0,00','R$ 500,00','R$ 200,00','R$ 300,00','R$ 0,00']);
  await page.getByText(/saldo provisório/).waitFor();
  await checkWidth();
  console.log('Quadro de saldo OK');
  const paid=page.getByRole('table',{name:'Antecipação parcial'}),box=page.getByRole('dialog');
  await paid.getByRole('button',{name:'Registrar pagamento'}).click();
  assert.equal(await box.getByLabel(/^Valor pago/).inputValue(),'135,00');
  await box.getByLabel('Data do pagamento').fill('2027-02-25');
  await checkWidth();
  await box.getByRole('button',{name:'Registrar pagamento'}).click();
  await paid.getByText('02/2027').waitFor();
  await paid.getByRole('button',{name:'Conferir'}).click();
  await box.getByLabel('Motivo').fill('Valor digitado errado');
  await box.getByRole('button',{name:'Desfazer registro'}).click();
  await paid.getByText('Sem pagamento').waitFor();
  assert.deepEqual(payments,[{paidOn:'2027-02-25',paidCents:'13500'},{reason:'Valor digitado errado'}]);
  console.log('Pagamento da antecipação OK');

  await visit('/departments/operations?module=accounting&competence='+competence+'&routine=integrations');
  await page.getByRole('button',{name:/^Integrar Crédito da antecipação/}).click();
  await page.getByLabel(/^ICMS a recuperar/).selectOption('1.05');
  await page.getByLabel(/^Conta em que a antecipação/).selectOption('4.01');
  await checkWidth();
  await page.locator('[data-action=execute]').click();
  for(let i=0;i<50&&!entries.length;i++)await page.waitForTimeout(100);
  assert.deepEqual(entries,[{icmsCreditAccount:'1.05',anticipationAccount:'4.01'}]);
  console.log('Lançamento do crédito no Contábil OK');

  await visit('/departments/operations?defaults=open');
  await page.getByLabel('Empresa e CNPJ').selectOption(company.id);
  const summary=page.getByText(/^Saldo credor inicial/);
  assert.match(await summary.innerText(),/2027-01/);
  await summary.click();
  const icms=page.getByLabel('Saldo de ICMS (R$)'),ipi=page.getByLabel('Saldo de IPI (R$)');
  assert.equal(await icms.inputValue(),'1234,56');
  // Keeps what is being typed, refuses letters and stores cents.
  await icms.fill('');await icms.pressSequentially('2500,5');
  assert.equal(await icms.inputValue(),'2500,5');
  await ipi.pressSequentially('1a0');
  assert.equal(await ipi.inputValue(),'10');
  await page.getByLabel('Mês em que o saldo começa a valer').fill('2027-02');
  await checkWidth();
  await page.getByRole('button',{name:'Salvar como padrão'}).click();
  await page.getByText('Padrões salvos para esta empresa.').waitFor();
  assert.deepEqual(saved[0].preferences,{openingCreditMonth:'2027-02',openingCreditICMSCents:'250050',openingCreditIPICents:'1000'});
  assert.equal(await icms.inputValue(),'2500,5');
  console.log('Saldo credor inicial OK');

  await visit('/departments/operations?module=fiscal&competence=2027-03&routine=catalog');
  await page.getByRole('button',{name:'ICMS e ISS',exact:true}).click();
  const rates=page.getByRole('region',{name:'Alíquotas locais'});
  await rates.getByRole('listitem').first().waitFor();
  assert.equal(await rates.getByRole('listitem').count(),27);
  await rates.getByText(/Interestadual 7% · interna em BA 20,5% · diferença 13,5%/).waitFor();
  await rates.getByLabel('Mercadoria importada').check();
  await rates.getByText(/Interestadual 4%/).waitFor();
  assert.match(await rates.getByRole('button',{name:/^MS/}).innerText(),/17%[\s\S]*19% em 11\/03\/2027/);
  await rates.getByRole('button',{name:/^BA/}).click();
  await page.getByRole('dialog').getByText(/Cosméticos/).waitFor();
  await page.getByRole('dialog').getByRole('heading',{name:'Carga menor dentro do estado'}).waitFor();
  await page.getByRole('dialog').getByText(/art. 268, XLVI · NCM/).waitFor();
  await checkWidth();
  await page.getByRole('dialog').getByRole('button',{name:'Fechar detalhes'}).click();
  await rates.getByRole('button',{name:/^ISS/}).click();
  await rates.getByLabel('Município').fill('vitoria da conq');
  assert.equal(await rates.getByRole('listitem').count(),1);
  await rates.getByLabel('Município').fill('salvador');
  await rates.getByRole('button',{name:/^Salvador/}).click();
  await page.getByRole('dialog').getByText(/Lei 7.186\/2006/).waitFor();
  await checkWidth();
  await page.getByRole('dialog').getByRole('button',{name:'Fechar detalhes'}).click();
  console.log('Tabela de ICMS e ISS OK');

  await visit('/departments/operations?module=fiscal&competence='+competence+'&routine=docs');
  await page.locator('#moduleContent table').last().locator('tbody tr').filter({hasText:'88'}).locator('td').first().click();
  const popup=page.getByRole('dialog');
  await popup.getByRole('button',{name:'Editar dados da nota'}).click();
  await popup.getByRole('heading',{level:2,name:/Nota 88 · Item 1/}).waitFor();
  await popup.getByText('Este produto pode ter carga menor em BA').waitFor();
  await checkWidth();
  await popup.getByRole('button',{name:'Confirmar carga de 12%'}).click();
  await popup.getByText('Carga informada neste item.').waitFor();
  assert.equal(await popup.getByLabel(/^Alíquota de ICMS do produto em BA/).inputValue(),'12');
  await popup.getByLabel('A compra é insumo da industrialização?').selectOption('YES');
  await popup.getByLabel('Destino da compra').selectOption('USE');
  await popup.getByLabel(/^IVA-ST do produto/).waitFor();
  await popup.getByLabel(/^Alíquota de ICMS do produto em BA/).fill('12');
  await checkWidth();
  await popup.getByRole('button',{name:'Fechar detalhes'}).click();
  await popup.waitFor({state:'detached'});
  await page.getByText('Alíquota do produto no estado · geral → 12%').waitFor().catch(()=>page.getByText(/geral → 12%/).waitFor());
  await page.getByLabel('Justificativa / observação').fill('Conferido no cadastro do produto');
  await page.locator('[data-action=execute]').click();
  for(let i=0;i<50&&!reviews.length;i++)await page.waitForTimeout(100);
  assert.deepEqual(reviews[0]?.corrections.map(c=>[c.field,c.before,c.after]).sort(),[['internalRateBps','','1200'],['ipiCredit','','YES'],['purchaseUse','','USE']]);
  assert.deepEqual(errors,[]);
  console.log('Campos de IPI, de destino da compra e de alíquota por estado OK');
}catch(error){
  if(errors.length)console.error(errors);
  throw error;
}finally{await browser.close();}
