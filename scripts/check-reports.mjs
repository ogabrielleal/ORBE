import {chromium} from 'playwright';
import assert from 'node:assert/strict';
process.loadEnvFile(new URL('../.env',import.meta.url));
const origin='http://localhost:3000'
const api='http://localhost:3001/api/v1/tenants/current/';
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
const page=await browser.newPage({locale:'pt-BR',viewport:{width:1440,height:900},deviceScaleFactor:.75});
page.setDefaultTimeout(10000);
async function visit(p){await page.goto(origin+p);await page.waitForLoadState('networkidle');await page.locator('main h1').first().waitFor()}
const resize=(width,height=820)=>page.setViewportSize({width,height})
try{
await page.goto(origin+'/inicio');
await page.waitForURL('http://localhost:8080/realms/orbe/**');
await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
await page.locator('#kc-login').click();
await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const button=name=>page.getByRole('button',{name,exact:true});
const company={id:'00000000-0000-4000-8000-000000002009',name:'Empresa para testes',cnpj:'00000000000100',state:'SP',city:'3550308'};
const competence='2026-01',header={company,companies:[company],competence};
const item={index:1,description:'Mercadoria para revenda',sku:'AB1',cfop:'5102',ncm:'12345678',cst:'00',unit:'UN',quantity:'2000',
  gross:'8000',base:'8000',icms:'800',ipi:'0',pis:'80',cofins:'100',opening:'5000',iss:null,retained:null,operation:'VENDA',purpose:'Normal',accumulator:'A'};
const doc={type:'NFE',id:'document1',key:'FISC001',batch:'lot1',issuer:company.cnpj,recipient:'11111111000111',date:'2026-01-01',status:'validated',
  explicit:true,eligible:true,balanced:true,gross:'9000',items:[item,{...item,sku:'B2',cfop:'5101',index:2,gross:'1000',base:'1000',icms:'100'}]};
const docs=[doc,{...doc,id:'c',cancelled:true,key:'CANCEL-01'},{...doc,id:'d',key:'ENTRADA-01',issuer:doc.recipient,recipient:company.cnpj,
  items:[{...item,quantity:'3000',cfop:'1102',operation:'COMPRA',gross:'9000'}]},
  {...doc,id:'e',date:'2026-01-15',key:'SERVICO-01',type:'NFSE',gross:'5000',items:[{...item,description:'Consultoria de software',operation:'SERVICO_PRESTADO',cfop:'',
  gross:'5000',base:'5000',iss:'250',retained:'100',serviceCode:'0103',city:'3550308'}]}];
const line={lineId:'document1-1',ruleCode:'VENDA',method:'SIMPLES_PROGRESSIVE',baseCents:'8000',taxCents:'400',
  components:{nominalRateBps:500,rbt12Cents:'1000000',effectiveRateNumerator:'500000000',deductionCents:'0',dasCPPCents:'300',dasIRPJCents:'100'}};
const taxes=[{code:'DAS',regime:'SIMPLES',tax:'400',credits:'0',status:'approved',base:'8000',lines:[line],sources:[{title:'Anexo I',url:'https://www.planalto.gov.br/'}]},
  {code:'IRPJ',regime:'REAL',tax:'1000',credits:'100',status:'approved',base:'7000',lines:[{...line,method:'ACTUAL_PROFIT',components:{additionalTaxCents:'150'}}]}];
const employee={employeeId:'X1',code:'MAT01',gross:'100000',deductions:'25000',net:'75000',socialBase:'100000',incomeBase:'90000',inss:'10000',irrf:'5000',
  fgts:'8000',advance:'10000',cpp:'20000',rat:'1000',third:'5000',employerCost:'26000',salaryBase:'100000',dependents:'2',
  lines:[{nature:'EARNING',rubricCode:'BASE',description:'Salário base',amountCents:'100000'}]};
const run={employer:'A',type:'MONTHLY',id:'run1',status:'closed',gross:'200000',deductions:'50000',net:'150000',items:[employee,{...employee,employeeId:'X2',code:'MAT02'}]};
const task={id:'t1',workCode:'F01',title:'Conferir notas',competence,status:'triage',departmentCode:'FISCAL',cnpj:company.cnpj,
  dueAt:'2020-01-01T00:00:00Z',priority:'high',nextStatuses:['in_progress','waiting_partner'],checklist:[{id:'ck',title:'Conferir',required:true,status:'pending'}],
  history:[{newStatus:'triage',changedAt:'2026-01-03T12:00:00Z'}]};
const xml='<NFe><infNFe Id="NFe00000000000000000001"><ide><nNF>130</nNF><serie>1</serie><dhEmi>2026-01-01</dhEmi><natOp>VENDA</natOp><mod>55</mod></ide>'+
  '<emit><CNPJ>'+company.cnpj+'</CNPJ></emit><dest><CNPJ>'+doc.recipient+'</CNPJ></dest><det><prod><cProd>1</cProd><xProd>Produto para revenda</xProd><CFOP>5102</CFOP>'+
  '<NCM>12345678</NCM><qCom>2.0000</qCom><uCom>UN</uCom><vProd>152.36</vProd></prod></det><total><ICMSTot><vNF>152.36</vNF></ICMSTot></total></infNFe></NFe>';
const service='<NFSe><infNFSe Id="NFSe00000000000000000001"><nNFSe>2</nNFSe><dhEmi>2026-01-01</dhEmi><emit><CNPJ>'+company.cnpj+'</CNPJ></emit>'+
  '<cTribNac>0101</cTribNac><xDescServ>Serviços de assessoria</xDescServ><vServ>300.00</vServ><vISSQN>15.00</vISSQN></infNFSe></NFSe>';
const state='c'.repeat(64);
let connected=false,syncEnabled=false;
await page.context().route('https://app.sieg.com/**',route=>route.fulfill({status:302,headers:{location:origin+'/sieg-callback.html?state='+state+'&accessToken=temporary'}}));
const decision={description:'CANETA ESF AZUL',conditions:{operation:'venda',regime:'SIMPLES',origin:'SP',destination:'SP'},before:{ncm:'22030000',cfop:'5102'},
  codes:{ncm:'96081000',cfop:'5102'},alerts:[],basis:'Conferido com o cadastro do produto',sourceUrl:'https://example.invalid/',validFrom:'2026-01-01',validTo:'2026-12-31',
  status:'pending',createdAt:'2026-01-05T12:00:00Z',reviewedAt:null,reviewNote:null,endReason:null,mine:false,number:'31',model:'NFE'};
const decisions=[{...decision,id:'d1'},{...decision,id:'d2',description:'BORRACHA ESC',mine:true}],decided=[];
const selections=[],uploads=[],stored=[],reviews=[],proposals=[];
const pendingId='00000000-0000-4000-8000-000000002010';
const guidance={pack:'TESTE',version:1,regime:'SIMPLES',sources:[{title:'Fonte sintética',url:'https://example.invalid'}],
  rules:[{code:'TESTE',tax:'ICMS',description:'Café torrado moído',legalBasis:'Artigo de teste',sourceUrl:'https://example.invalid',match:{operation:'VENDA',ncm:'01020304'}},{code:'DIFAL',tax:'DIFAL',description:'',match:{operation:'COMPRA'}},{code:'ANTECIPACAO',tax:'ANTECIPACAO',description:'',match:{operation:'COMPRA'}}]};
await page.route(api+'**',async route=>{
 const req=route.request(),path=req.url().slice(api.length).split('?')[0];
 const json=data=>route.fulfill({json:data});
 if(path==='engines/rules/packs')return json([{id:'abc',code:'TESTE',name:'Teste de versão',activeVersion:1,
   pending:[{id:pendingId,number:2,status:'draft',validFrom:'2026-02-01'}]}]);
 if(path==='engines/rules/versions/'+pendingId)return json({pack:'TESTE',version:2,rules:{rules:[{code:'CONFERE_RASCUNHO'}]}});
 if(path==='department-dashboard/fiscal-review')return json({checks:[],simple2026:true});
 if(path==='engines/fiscal/decisions')return json(decisions);
 if(path.startsWith('engines/fiscal/decisions/')){
   const [id,action]=path.split('/').slice(-2),body=req.postDataJSON();decided.push({id,action,body});
   decisions.find(d=>d.id===id).status=action==='end'?'revoked':body.decision==='approved'?'active':'rejected';
   return json({id});
 }
 if(path==='engines/rules/catalog'){proposals.push(req.postDataJSON());return json({versionNumber:2});}
 if(path==='department-dashboard/fiscal')selections.push({...(req.method()==='POST'?req.postDataJSON():Object.fromEntries(new URL(req.url()).searchParams))});
 if(path==='department-dashboard/fiscal')return json({...header,guidance,documents:docs,bookSettings:{state:'SP',city:'3550308',code:'TESTE'},
   fiscal:{gross:'23000',regime:'SIMPLES',taxes,notices:[],closed:false,batches:1,validated:1,documents:4,needsRevenue:true,needsSublimit:true}});
 if(path==='department-dashboard/payroll')return json({...header,runs:[run,{...run,id:'draft2',status:'requires_review'}],
   staff:run.items.map(i=>({category:'CLT',id:i.employeeId,code:i.code,employer:'A',salary:'100000',admission:'2022-01-02'}))});
 if(path==='calculation-defaults/options')return json({packs:[],accounts:[],obligations:[],categories:[]});
 if(path==='calculation-defaults')return json({offices:[{...company,revision:0,preferences:{}}],employers:[],partners:[]});
 if(path==='engines/fiscal/obligations')return json([{id:'1',obligationCode:'TESTE',status:'prepared',jurisdictionType:'STATE',dueDate:'2026-02-01'}]);
 if(path==='engines/fiscal/documents/'+pendingId+'/review'){reviews.push(req.postDataJSON());return json({decision:'validated'});}
 if(path==='engines/fiscal/documents/batches'){uploads.push(req.postDataJSON());return json({status:'received'});}
 if(path==='documents/sieg')return json({configured:connected,partner:{connected,manage:true,valid:connected}});
 if(path==='documents/sieg/sync'){
   if(req.method()==='POST'){
     const body=req.postDataJSON();assert.equal(body.establishmentId,company.id);syncEnabled=body.enabled;
   }
   return json({manage:true,enabled:syncEnabled,documents:6,cancellations:2,pending:1,skipped:0,files:[]});
 }
 if(path==='documents/sieg/oauth/begin')return json({url:'https://app.sieg.com/AuthorizeAccess.aspx?clientId=mock&state='+state+'&accessLevel=read',origin});
 if(path==='documents/sieg/oauth/complete'){
   assert.deepEqual(req.postDataJSON(),{establishmentId:company.id,state,temporary:'temporary'});
   connected=true;return json({connected});
 }
 if(path==='documents/sieg/oauth/disconnect'){connected=false;return json({connected});}
 if(path==='documents/sieg/batch'){
   const filters=req.postDataJSON();
   assert.deepEqual(filters,{establishmentId:company.id,competence,model:'NFE',direction:'SAIDA',skip:0});
   return json({files:[{name:'SIEG-1.xml',base64:Buffer.from(xml).toString('base64')}],duplicates:1,rejected:2,nextSkip:null});
 }
 if(path==='documents'&&req.method()==='POST'){
   const body=req.postDataJSON();stored.push(body.fileName);return json({id:'local'+stored.length});
 }
 if(path==='documents')return json(['A','B','C'].map(id=>({id,fileName:id+'.xml',status:'active',sha256:id.toLowerCase().repeat(64)})));
 if(path.startsWith('documents/'))return route.fulfill({contentType:'application/xml',body:path.includes('/A/')?xml:path.includes('/B/')?service:xml.replace(company.cnpj,'00000000000200')});
 if(path==='workflow/tasks'){
   const offset=new URL(req.url()).searchParams.get('offset');
   if(offset){assert.equal(offset,'50');return json([{...task,id:'last',workCode:'T51',status:'completed'}]);}
   return json([task,...Array.from({length:49},(_,i)=>({...task,id:'done'+i,workCode:'D'+i,title:'Encerrada',status:'completed',departmentCode:'PAYROLL'}))]);
 }
 if(path==='workflow/tasks/t1')return json(task);
 if(path==='workflow/tasks/t1/transitions'){assert.equal(req.postDataJSON().toStatus,'in_progress');task.status='in_progress';return json(task);}
 if(path.startsWith('department-dashboard/')||path.startsWith('engines/'))return json([]);
 if(req.method()!=='GET'){errors.push('Unexpected mutation: '+path);return route.abort();}
 return route.continue();
});
const open=async(module,section)=>visit('/departments/operations?module='+module+'&competence='+competence+'&routine='+section);
const chooser=page.getByRole('combobox',{name:'Escolher relatório'});
const report=async id=>{await chooser.selectOption(id);await page.waitForFunction(id=>Array.from(document.querySelectorAll('select')).some(node=>node.value===id),id);};
const table=page.locator('#moduleContent table').last();
const checkWidth=async()=>{
 for(const width of [320,390,768,1440]){
   await resize(width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width+' '+new URL(page.url()).search);
 }
};
await open('fiscal','docs');
const popup=page.getByRole('dialog');
const closePopup=async()=>{await popup.getByRole('button',{name:'Fechar detalhes'}).click();await popup.waitFor({state:'detached'});};
// A lista traz uma linha por nota. Itens, pendências e fontes ficam no popup.
await table.locator('tbody tr').first().waitFor();
assert.equal(await table.locator('tbody tr').count(),4);
assert.equal(await page.getByText('O que conferir',{exact:true}).count(),0);
assert.equal(await table.locator('thead th:visible').count(),7);
await table.locator('tbody tr').filter({hasText:'SERVICO-01'}).locator('td').first().click();
await popup.getByText('O que conferir',{exact:true}).waitFor();
assert.ok(await popup.locator('a[href$="lcp116.htm"]').count()>0);
await checkWidth();
await popup.getByRole('button',{name:'← Anterior'}).click();
await popup.getByRole('heading',{level:2,name:/ENTRADA-01/}).waitFor();
await page.keyboard.press('Escape');
await popup.waitFor({state:'detached'});
await button('Todas as colunas').click();
assert.ok(await table.locator('thead th:visible').count()>10);
await button('Lista resumida').click();
await page.emulateMedia({media:'print'});
assert.ok(await table.locator('thead th:visible').count()>10);
await page.emulateMedia({media:'screen'});
await report('review-items');
await checkWidth();
await report('out-1');
assert.equal(await table.locator('tbody tr').count(),3);
await page.getByRole('combobox',{name:'Situação',exact:true}).selectOption({label:'Cancelado'});
assert.equal(await table.locator('tbody tr').count(),1);
assert.match(await table.innerText(),/CANCEL-01/);
await report('billing');
await page.getByText('Mais filtros').click();
await page.getByLabel('Emissão de',{exact:true}).fill('2026-01-15');
assert.equal(await table.locator('tbody tr').count(),1);
assert.match(await table.locator('tbody tr td').nth(4).innerText(),/50,00/);
await button('Limpar filtros').click();
assert.equal(await table.locator('tbody tr').count(),3);
await report('book-out');
assert.equal(await table.locator('tbody tr').count(),2);
assert.doesNotMatch(await table.innerText(),/CANCEL-01/);
await report('iss');
assert.match(await table.innerText(),/1,00/);
await report('products');
assert.match(await table.locator('tbody tr').first().innerText(),/AB1/);
assert.equal(await table.locator('tbody tr').first().locator('td').nth(8).textContent(),'6');
await report('electronic');
assert.match(await table.innerText(),/TESTE/);
await button('Importar documentos').click();
const selectFile=page.getByRole('combobox',{name:'XML do escritório'});
await selectFile.selectOption('C');await button('Ler itens do XML').click();
await page.getByText(/Confira o CNPJ/).waitFor();
for(const id of ['A','B']){
 await selectFile.selectOption(id);await button('Ler itens do XML').click();
 await page.getByText(/Rascunho incluído/).waitFor();
}
await checkWidth();
await page.locator('[data-action=execute]').click();
await page.getByText('Resultado da operação',{exact:true}).waitFor();
assert.equal(uploads.length,1);assert.equal(uploads[0].documents.length,2);
assert.equal(uploads[0].documents[0].normalizedPayload.items[0].quantityMilli,'2000');
assert.equal(uploads[0].documents[1].normalizedPayload.items[0].issCents,'1500');
await open('fiscal','overview');
await page.getByLabel(/^Receita de 12 meses/).fill('4000000,00');
await page.getByText(/Some de 01\/2025 a 12\/2025/).waitFor();
await page.getByRole('combobox',{name:'ICMS, ISS e IBS'}).selectOption('EXCEEDED');
for(let i=0;i<50&&selections.at(-1)?.sublimitStatus!=='EXCEEDED';i++)await page.waitForTimeout(100);
assert.equal(selections.at(-1).rbt12Cents,'400000000');assert.equal(selections.at(-1).sublimitStatus,'EXCEEDED');
await checkWidth();
await open('fiscal','docs');
await button('Importar documentos').click();
const nfe=xml.replace('Produto para revenda','Café torrado moído').replace('</prod>', '</prod><imposto><ICMS><ICMS00><CST>00</CST><vBC>90.00</vBC></ICMS00></ICMS><ICMSUFDest><vICMSUFDest>3.00</vICMSUFDest></ICMSUFDest>'+
 '<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>113.20</vBC><vIBS>0.11</vIBS><gCBS><vCBS>1.02</vCBS></gCBS></gIBSCBS></IBSCBS></imposto>');
await page.locator('input[type=file]').setInputFiles([nfe,service,nfe,'<nota/>'].map((x,i)=>({name:'nota'+i+'.xml',mimeType:'text/xml',buffer:Buffer.from(x)})));
await page.getByText(/2 de 4 arquivo/).waitFor();
assert.deepEqual(stored,['nota0.xml','nota1.xml']);
await page.getByLabel('Filtrar itens').fill('assessoria');
await button('Conferir nota 2 item 1').click();
await page.getByText(/Nota .* · Item 1 · Serviços de assessoria/).waitFor();
assert.equal(await button('Aplicar sugestão ao item').count(),0);
await closePopup();
await page.getByLabel('Filtrar itens').fill('');
await button('Conferir nota 1 item 1').click();
await page.getByText('Consultar catálogo fiscal',{exact:true}).click();
await page.getByLabel('Produto ou NCM',{exact:true}).fill('0901.21.00');
await button('Usar NCM').click();
assert.equal(await page.getByLabel('NCM · nota 1 item 1',{exact:true}).inputValue(),'09012100');
await page.getByText('Consultar catálogo fiscal',{exact:true}).click();
await page.getByRole('link',{name:'Artigo de teste ↗'}).waitFor();
await button('Aplicar sugestão ao item').click();
assert.equal(await page.getByLabel('NCM · nota 1 item 1',{exact:true}).inputValue(),'01020304');
await checkWidth();
await closePopup();
await page.locator('[data-action=execute]').click();
await page.getByText('Resultado da operação',{exact:true}).waitFor();
const loaded=uploads[1].documents[0].normalizedPayload.items[0];
assert.equal(loaded.icmsBaseCents,'9000');assert.equal(loaded.reformBaseCents,'11320');
assert.equal(loaded.icmsDifalCents,'300');assert.equal(loaded.icmsStCents,undefined);assert.equal(loaded.cbsCents,'102');assert.equal(loaded.metadata.taxClass,'000001');
assert.equal(loaded.metadata.ncm,'01020304');
docs.push({...doc,id:pendingId,key:'PENDENTE-001',xmlOrigin:true,status:'received',gross:item.gross,eligible:false,
  items:[{...item,description:'Café torrado moído',icmsBase:null,direction:'ENTRADA',origin:'MG',destination:'SP'}]});
await button('Conferir documentos recebidos →').click();
await button('Corrigir e validar').click();
await page.locator('.engine-fields').getByRole('combobox',{name:'Registro'}).selectOption(pendingId);
await button('Conferir nota 1 item 1').click();
await button('Aplicar sugestão ao item').click();
await page.getByText('Completar bases e valores ausentes',{exact:true}).click();
await page.getByLabel(/Alíquota de ICMS do produto no estado/).selectOption('1200');
await page.getByLabel(/IVA-ST do produto/).pressSequentially('28,5');
await page.getByLabel(/Base de ICMS/).fill('67,89');
await page.getByLabel(/^Regime do fornecedor/).selectOption('SIMPLES');
await page.getByLabel(/Valor de CBS do Simples/).fill('1,75');
await page.getByLabel(/Valor de CBS do Simples/).blur();
await closePopup();
const reason=page.getByLabel('Justificativa / observação');
await reason.focus();
await page.locator('[data-action=execute]').click();
await page.getByText('Informe a justificativa e a fonte das correções.').waitFor();
assert.equal(reviews.length,0);
await reason.fill('Fonte sintética do pacote de teste');
await page.locator('[data-action=execute]').click();
await button('Conferir apurações →').click();
await page.waitForURL(/routine=assess/);
assert.deepEqual(reviews[0].corrections,[
 {index:1,field:'ncm',before:'12345678',after:'01020304'},
 {index:1,field:'supplierRegime',before:'',after:'SIMPLES'},
 {index:1,field:'internalRateBps',before:'',after:'1200'},
 {index:1,field:'stMarginBps',before:'',after:'2850'},
 {index:1,field:'icmsBaseCents',before:'',after:'6789'},
 {index:1,field:'cbsSimplesCents',before:'',after:'175'}
]);
docs.pop();
// Uma nota já validada aparece na lista e abre a edição pelo popup.
docs.push({...doc,id:pendingId,key:'VALIDADA-01',number:'77'});
await open('fiscal','docs');
await button('Corrigir e validar').click();
await page.getByText(/1 nota aguarda conferência/).waitFor();
assert.equal(await page.locator('.engine-fields').getByRole('combobox',{name:'Registro'}).locator('option').count(),docs.length+1);
await open('fiscal','docs');
await table.locator('tbody tr').filter({hasText:'77'}).locator('td').first().click();
await popup.getByRole('button',{name:'Corrigir e validar'}).waitFor();
await popup.getByRole('button',{name:'Editar dados da nota'}).click();
await popup.getByRole('heading',{level:2,name:/Nota 77 · Item 1/}).waitFor();
await popup.getByLabel('Descrição',{exact:true}).fill('Produto conferido');
await popup.getByLabel(/^Valor de ICMS\s*R\$/).first().fill('7,50');
await popup.getByLabel(/^Valor de ICMS\s*R\$/).first().blur();
await checkWidth();
await closePopup();
await page.locator('[data-action=execute]').click();
await page.getByText('Informe a justificativa e a fonte das correções.').waitFor();
await page.getByLabel('Justificativa / observação').fill('Conferido no DANFE');
await page.locator('[data-action=execute]').click();
await button('Conferir apurações →').waitFor();
assert.deepEqual(reviews.at(-1).corrections,[{index:1,field:'description',before:'Mercadoria para revenda',after:'Produto conferido'},{index:1,field:'icmsCents',before:'800',after:'750'}]);
console.log('Nota validada listada e editada pelo popup OK');
docs.pop();
const automated={...doc,id:pendingId,key:'SIEG-CLASS',number:'31',status:'received',synced:true,eligible:false,analysis:{
  key:'current-classification',pack:'TESTE',version:1,regime:'SIMPLES',items:[
    {index:1,ambiguous:false,issues:[],evidence:[{code:'A',tax:'DAS',description:'Mercadoria para revenda',similarity:100,
      proposed:{ncm:'01020304'},legalBasis:'Referência do produto de teste',sourceUrl:'https://example.invalid/'}],
      changes:[{index:1,field:'ncm',before:'12345678',after:'01020304'}]},
    {index:2,ambiguous:true,issues:['Classificações concorrentes'],evidence:[],changes:[]}
  ]}};
docs.push(automated);
await open('fiscal','docs');
await page.getByRole('button',{name:/Revisar itens .2./}).click();
await button('Aplicar sugestões da nota (1)').click();
await page.getByText('Justificativa pendente',{exact:true}).waitFor();
await button('Conferir nota 1 item 1').click();
await page.getByRole('link',{name:/Referência do produto de teste/}).first().waitFor();
assert.equal(await page.getByLabel('NCM · nota 1 item 1',{exact:true}).inputValue(),'01020304');
await popup.getByRole('button',{name:'Próximo →'}).click();
await page.getByLabel('NCM · nota 1 item 2',{exact:true}).waitFor();
await page.getByLabel('Justificativa e base legal do item 2').fill('Revisão manual com referência de teste');
await checkWidth();
await closePopup();
assert.equal(await page.getByText('Justificativa pendente',{exact:true}).count(),0);
await reason.fill('Fonte do catálogo de teste');
await checkWidth();
await page.locator('[data-action=execute]').click();
await button('Conferir apurações →').waitFor();
assert.deepEqual(reviews.at(-1).siegReview,{key:'current-classification',reasons:{2:'Revisão manual com referência de teste'}});
assert.deepEqual(reviews.at(-1).corrections,[{index:1,field:'ncm',before:'12345678',after:'01020304'}]);
docs.pop();
console.log('Conferência do SIEG, aplicação da sugestão e justificativa individual OK');
docs.push({...automated,key:'MEMORIA-01',number:'32',analysis:{...automated.analysis,key:'memory',items:[
  {index:1,ambiguous:false,issues:[],checks:[],evidence:[{code:'11111111',tax:'MEMÓRIA',memory:true,description:'Decisão aprovada em 10/01/2026',similarity:100,
    proposed:{ncm:'01020304'},legalBasis:'Cadastro do produto conferido',sourceUrl:''}],changes:[{index:1,field:'ncm',before:'12345678',after:'01020304'}]},
  {index:2,ambiguous:false,issues:['CFOP 5101 indica operação interna.'],changes:[],evidence:[],
    checks:[{rule:'CFOP_DESTINO',level:'error',text:'CFOP 5101 indica operação interna.',basis:'Convênio s/nº de 1970',url:'https://example.invalid/cfop'}]}
]}});
await open('fiscal','docs');
await page.getByRole('button',{name:/Revisar itens .2./}).click();
await page.getByText('As correções de decisões aprovadas foram preenchidas automaticamente.',{exact:false}).waitFor();
assert.match(await reason.inputValue(),/Cadastro do produto conferido/);
await button('Conferir nota 1 item 1').click();
await popup.getByText(/Decisão aprovada para este produto/).waitFor();
assert.equal(await page.getByLabel('NCM · nota 1 item 1',{exact:true}).inputValue(),'01020304');
assert.equal(await popup.getByLabel(/Lembrar nos próximos documentos/).count(),0);
await popup.getByRole('button',{name:'Próximo →'}).click();
await popup.getByRole('link',{name:/Convênio s\/nº de 1970/}).waitFor();
await popup.getByLabel('Justificativa e base legal do item 2').fill('Entrega interna conferida');
await popup.getByLabel(/Lembrar nos próximos documentos/).check();
await checkWidth();
if(process.env.ORBE_SHOTS)await page.screenshot({path:process.env.ORBE_SHOTS+'/item.png'});
await closePopup();
await page.locator('[data-action=execute]').click();
await button('Conferir apurações →').waitFor();
assert.deepEqual(reviews.at(-1).remember,[2]);
assert.deepEqual(reviews.at(-1).corrections,[{index:1,field:'ncm',before:'12345678',after:'01020304'}]);
docs.pop();
await open('fiscal','catalog');
await button('Decisões salvas').click();
await page.getByText('Decisões por produto · 2 para aprovar').waitFor();
await checkWidth();
await button('Conferir decisão de BORRACHA ESC').click();
assert.equal(await popup.getByRole('button',{name:'Aprovar',exact:true}).isDisabled(),true);
await closePopup();
await button('Conferir decisão de CANETA ESF AZUL').click();
await popup.getByText('22030000 → 96081000').waitFor();
await checkWidth();
if(process.env.ORBE_SHOTS)await page.screenshot({path:process.env.ORBE_SHOTS+'/decisao.png'});
await popup.getByRole('button',{name:'Aprovar',exact:true}).click();
await page.getByText(/Decisão aprovada. As próximas notas/).waitFor();
await button('Conferir decisão de CANETA ESF AZUL').click();
assert.equal(await popup.getByRole('button',{name:'Deixar de usar'}).isDisabled(),true);
await popup.getByLabel('Motivo para deixar de usar').fill('Produto reformulado');
await popup.getByRole('button',{name:'Deixar de usar'}).click();
await page.getByText(/Decisão encerrada/).waitFor();
assert.deepEqual(decided,[{id:'d1',action:'review',body:{decision:'approved'}},{id:'d1',action:'end',body:{reason:'Produto reformulado'}}]);
console.log('Memória por produto, conferência entre códigos, segunda aprovação e encerramento OK');
await open('fiscal','catalog');
await page.getByLabel('Produto ou NCM',{exact:true}).fill('cafe torrado');
await page.getByText('0901.21.00',{exact:true}).first().waitFor();
await checkWidth();
await button('IBS e CBS · cClassTrib').click();
await page.getByLabel('Situação, CST ou cClassTrib',{exact:true}).fill('200003');
await page.locator('a[href$="#art125"]').waitFor();
await button('Produtos da empresa').click();
await page.getByText('Preparar classificações para revisão',{exact:true}).click();
await page.getByLabel('Regra e operação').selectOption('TESTE');
await page.getByLabel('Descrição técnica do produto').fill('Café torrado de teste');
await page.getByLabel('Produto ou NCM',{exact:true}).fill('09012100');
await button('Usar NCM').click();
await button('Incluir na revisão').click();
await checkWidth();
await button('Criar rascunho da versão (1)').click();
await page.getByText(/Rascunho v2 criado/).waitFor();
assert.equal(proposals[0].establishmentId,company.id);
assert.equal(proposals[0].products[0].match.ncm,'09012100');
await open('fiscal','rules');
await button('Aprovar versão').click();
await page.locator('.engine-fields').getByRole('combobox',{name:'Registro'}).selectOption(pendingId);
await page.locator('pre').filter({hasText:'CONFERE_RASCUNHO'}).waitFor();
assert.equal(await page.locator('[data-action=execute]').isDisabled(),false);
console.log('Catálogo oficial, revisão na nota, proposta e prévia da versão por empresa OK');
console.log('Entrada múltipla, duplicidade, XML inválido, classificação e bases de reforma OK');
await open('fiscal','reports');
await report('direct');assert.match(await table.innerText(),/1,50/);
await report('das-parts');assert.match(await table.innerText(),/IRPJ/);
console.log('Fiscal OK, livros, ISS, filtros, cancelamento, estoque, IRPJ, DAS, NF-e e NFS-e');
await open('payroll','reports');
for(const id of ['pay-summary','extract','rubrics','inss','irrf','costs','gps','dependents','reserves','advance-receipts','receipts']){
 await report(id);assert.ok(await table.locator('tbody tr').count(),id);
 if(id==='gps')assert.equal(await table.locator('tbody tr').first().locator('td').nth(-2).textContent(),'R$ 360,00');
 if(id.endsWith('receipts')||id==='receipts'){
   await button('Imprimir lote (2)').waitFor();
   await page.emulateMedia({media:'print'});
   assert.equal(await page.locator('article:visible').filter({hasText:'Nome e assinatura'}).count(),2);
   assert.ok((await page.pdf({printBackground:true})).length>1500);
   await page.emulateMedia({media:'screen'});
   await page.getByRole('combobox',{name:'Matrícula'}).selectOption('MAT01');
   await button('Imprimir lote (1)').waitFor();
 }
}
await checkWidth();console.log('Pessoal OK, encargos, dependentes, provisões, impressão em lote e individual');
await visit('/operations');
await button('Carregar mais tarefas').click();
await button('Todas 51').waitFor();
await button('Atrasadas 1').click();
assert.equal(await page.locator('.task-row').count(),1);
await page.locator('.task-row').click();
await popup.waitFor();
await button('Em execução').waitFor();
assert.equal(await button('Aprovada').count(),0);
await page.getByText('Histórico da tarefa').click();
await checkWidth();
await button('Em execução').click();await page.getByText('Operação concluída.').waitFor();
assert.equal(task.status,'in_progress');
await closePopup();
const offices=['A','B'].map((code,i)=>({tenantId:'e9dbfc01-3070-4120-8618-7263bfe9401'+i,legalName:'Escritório '+code,status:'active'}));
await page.route('http://localhost:3001/api/v1/me',route=>route.fulfill({json:{user:{id:company.id},memberships:offices}}));
const office=page.getByRole('combobox',{name:'Escritório',exact:true});
await visit('/operations');
assert.equal(await office.inputValue(),offices[0].tenantId);
const change=page.waitForRequest(req=>req.url()===api+'workflow/tasks'&&req.headers()['x-tenant-id']===offices[1].tenantId);
await office.selectOption(offices[1].tenantId);
await change;
await open('fiscal','docs');
assert.equal(await office.inputValue(),offices[1].tenantId);
await button('Importar documentos').click();
await page.getByText('Buscar no SIEG Hub',{exact:true}).click();
await button('Conectar com SIEG').click();
await button('Importar do SIEG').waitFor();
await page.getByText('Sincronização automática',{exact:true}).click();
await button('Ativar sincronização').click();
await button('Pausar sincronização').waitFor();assert.equal(syncEnabled,true);
await page.getByText(/6 documentos · 2 cancelamentos/).waitFor();
await button('Pausar sincronização').click();
await button('Ativar sincronização').waitFor();assert.equal(syncEnabled,false);
await button('Importar do SIEG').click();
await page.getByText(/1 de 1 arquivo/).waitFor();
await page.getByText(/2 fora dos filtros/).waitFor();
assert.equal(stored.at(-1),'SIEG-1.xml');
assert.equal(await page.getByRole('combobox',{name:'Origem do lote'}).inputValue(),'INTEGRATION');
assert.equal(await button('Importar do SIEG').isDisabled(),true);
await checkWidth();
page.once('dialog',dialog=>dialog.accept());
await button('Desconectar SIEG').click();
await button('Conectar com SIEG').waitFor();
assert.equal(connected,false);
const freight='<CTe><infCte Id="CTe352601'+company.cnpj+'57'+'1'.repeat(22)+'"><ide><mod>57</mod><nCT>18</nCT><natOp>Frete</natOp><dhEmi>2026-01-15</dhEmi></ide><emit><CNPJ>'+company.cnpj+'</CNPJ></emit><vPrest><vTPrest>25.00</vTPrest></vPrest></infCte></CTe>';
const coupon='<CFe><infCFe Id="CFe352601'+company.cnpj+'59'+'1'.repeat(22)+'"><ide><mod>59</mod><nCFe>21</nCFe><dEmi>20260115</dEmi></ide><emit><CNPJ>'+company.cnpj+'</CNPJ></emit><det><prod><xProd>Lápis</xProd><vProd>10.00</vProd></prod><vItem>9.00</vItem></det><total><vCFe>9.00</vCFe></total></infCFe></CFe>';
await page.locator('input[type=file]').setInputFiles([freight,coupon].map((x,i)=>({name:'sieg'+i+'.xml',mimeType:'text/xml',buffer:Buffer.from(x)})));
await page.getByText(/2 de 2 arquivo/).waitFor();
assert.deepEqual(stored.slice(-2),['sieg0.xml','sieg1.xml']);
console.log('SIEG simulado → ativação, pausa, CT-e, CF-e, rascunho e GED OK');
await visit('/operations');
assert.equal(await office.inputValue(),offices[1].tenantId);
console.log('Seleção de escritório entre Tarefas e Fiscal OK');
assert.deepEqual(errors,[]);
console.log('Fila e transições de tarefas OK');
}finally{await browser.close()}
