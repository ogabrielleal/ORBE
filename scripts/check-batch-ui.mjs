// Batch configuration of companies. Every company here is fictitious and nothing is saved.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
process.loadEnvFile(new URL('../.env',import.meta.url));
const origin='http://localhost:3000',endpoint='http://localhost:3001/api/v1/tenants/current/calculation-defaults';
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
const page=await browser.newPage({locale:'pt-BR',viewport:{width:1440,height:900}});
page.setDefaultTimeout(10000);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const fiscal={fiscalPack:'SN',regimeCode:'SIMPLES',jurisdictionType:'FEDERAL',jurisdictionCode:'BR',taxCode:'DAS'};
const company=(n,name,preferences={},regime='SIMPLES')=>({id:id(n),name,cnpj:String(n).padStart(14,'0'),revision:n,regime,state:'SP',city:'3509502',preferences});
let offices=[company(1,'Modelo fictício',{...fiscal,issCity:'3550308',electronicBookState:'SP',payrollPack:'DP',categoryCode:'CLT',employerId:id(91),partnerId:id(95),proLaboreCents:'100',debitAccount:'1.01'}),
  company(2,'Vazia fictícia'),company(3,'Diferente fictícia',{...fiscal,issCity:'3509502',electronicBookState:'SP',payrollPack:'DP',categoryCode:'CLT',employerId:id(93),debitAccount:'1.02'}),
  company(4,'Outro regime fictício',{},'REAL'),company(5,'Sem regime fictício',{},null)];
const original=structuredClone(offices);
const pack=(code,department,regime,rules=[])=>({code,name:'Pacote '+code,department,regime,jurisdictionType:'FEDERAL',jurisdictionCode:'BR',rules,terminations:[]});
const sent=[],errors=[];
let fail=false;
page.on('pageerror',e=>errors.push(e.message));
const button=name=>page.getByRole('button',{name,exact:true}),dialog=page.getByRole('dialog');
const target=name=>dialog.getByRole('checkbox',{name:'Aplicar em '+name});
async function visit(){
  await page.goto(origin+'/departments/operations?defaults=open');
  await page.getByText(/^Situação das empresas/).click();
}
try{
  await page.goto(origin+'/inicio');
  await page.waitForURL('http://localhost:8080/realms/orbe/**');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await button('Sair').waitFor();
  await page.route(endpoint+'**',async route=>{
    const req=route.request(),path=req.url().slice(endpoint.length);
    if(req.method()!=='GET'){
      const body=req.postDataJSON();sent.push({path,method:req.method(),body});
      if(fail)return route.fulfill({status:409,json:{message:'Vazia fictícia: Configuração alterada em outra sessão. Recarregue a tela.'}});
      const rows=body.items.map(i=>({id:i.establishmentId,revision:i.revision+1,preferences:i.preferences}));
      offices=offices.map(o=>({...o,...rows.find(r=>r.id===o.id)}));
      return route.fulfill({json:rows});
    }
    if(path==='/options')return route.fulfill({json:{packs:[pack('SN','fiscal','SIMPLES',[{code:'I',tax:'DAS'}]),pack('DP','payroll','GENERAL')],
      accounts:[{code:'1.01',name:'Caixa',type:'ASSET'},{code:'1.02',name:'Bancos',type:'ASSET'}],obligations:[],categories:['CLT']}});
    return route.fulfill({json:{departments:['payroll','fiscal','accounting'],offices,partners:[],
      employers:[1,2,3].map(n=>({id:id(90+n),establishmentId:id(n),code:'E'+n}))}});
  });

  await visit();
  const table=page.getByRole('table',{name:'situação das empresas'});
  assert.equal(await table.locator('tbody tr').count(),5);
  await button('Abrir detalhes de Sem regime fictício').click();
  await dialog.getByText(/Sem regime tributário no cadastro/).waitFor();
  await dialog.getByRole('heading',{name:'Falta em Fiscal'}).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Usar como modelo'}).count(),0);
  await page.keyboard.press('Escape');
  console.log('Situação OK: pendências por empresa e departamento');

  await button('Aplicar modelo a várias empresas').click();
  assert.equal(await dialog.getByLabel('Empresa modelo').inputValue(),id(1));
  assert.deepEqual([await target('Vazia fictícia').isChecked(),await target('Diferente fictícia').count(),await target('Outro regime fictício').count()],[true,0,0]);
  await dialog.getByText('2 empresas de outro regime ou sem regime no cadastro não aparecem.').waitFor();
  await dialog.getByText('Vazia fictícia',{exact:true}).click();
  await dialog.getByText('Campinas/SP').waitFor();
  await dialog.getByText('Pacote SN').waitFor();
  fail=true;
  await dialog.getByRole('button',{name:'Confirmar e salvar (1)'}).click();
  await dialog.getByText(/outra sessão.*Nenhuma empresa foi alterada/).waitFor();
  fail=false;
  await dialog.getByRole('button',{name:'Confirmar e salvar (1)'}).click();
  await page.getByText('Modelo aplicado a 1 empresa.').waitFor();
  assert.deepEqual(sent.at(-1),{path:'/batch',method:'PUT',body:{modelId:id(1),items:[{establishmentId:id(2),revision:2,
    preferences:{...fiscal,issCity:'3509502',electronicBookState:'SP',payrollPack:'DP',categoryCode:'CLT',employerId:id(92),debitAccount:'1.01'}}]}});
  console.log('Preenchimento OK: só campos vazios, sem sócio nem pró-labore');

  await button('Aplicar modelo a várias empresas').click();
  await dialog.getByText('Nenhuma empresa do mesmo regime tem algo a receber deste modelo.').waitFor();
  await dialog.getByRole('checkbox',{name:/Substituir valores/}).check();
  assert.equal(await target('Diferente fictícia').isChecked(),false,'substituição não pode vir marcada');
  assert.equal(await dialog.getByRole('button',{name:'Confirmar e salvar'}).isDisabled(),true);
  await target('Diferente fictícia').check();
  await dialog.getByText('0 a preencher e 1 a substituir, em 1 empresa.').waitFor();
  await dialog.getByText('Diferente fictícia',{exact:true}).click();
  await dialog.getByText('1.02 · Bancos').waitFor();
  await dialog.getByRole('button',{name:'Confirmar e salvar (1)'}).click();
  await page.getByText('Modelo aplicado a 1 empresa.').waitFor();
  assert.equal(sent.at(-1).body.items[0].preferences.debitAccount,'1.01');
  assert.equal(sent.length,3);
  console.log('Substituição OK: exige marcar a opção e a empresa');

  offices=original;
  await page.setViewportSize({width:375,height:812});
  await visit();
  await button('Aplicar modelo a várias empresas').click();
  await target('Vazia fictícia').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  assert.deepEqual(errors,[]);
  console.log('Configuração em lote OK, inclusive em tela pequena');
}finally{await browser.close();}
