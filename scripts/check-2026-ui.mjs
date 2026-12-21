import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {cases,extraPayroll} from './verify-2026.mjs';

const root=resolve(import.meta.dirname,'..');
process.loadEnvFile(resolve(root,'.env'));
const origin='http://localhost:3000';
const api='http://localhost:3001/api/v1/tenants/current/';
execFileSync(process.execPath,[resolve(root,'scripts/check-departments.mjs')],{
  cwd:root,env:{...process.env,ORBE_TEST_DASHBOARDS:'1'},stdio:'inherit'
});
const fixtures=JSON.parse(readFileSync(resolve(root,'.tmp/controls-2026.json'),'utf8'));
assert.equal(fixtures.length,cases.length+extraPayroll.length);
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||(existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')?'chrome':undefined)});
const page=await browser.newPage({locale:'pt-BR',viewport:{width:1440,height:960}});
page.setDefaultTimeout(10000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
let exportsChecked=0,indicators=0,comparisons=0;
const brl=n=>'R$ '+(n/100).toLocaleString('pt-BR',{maximumFractionDigits:2,minimumFractionDigits:2});
const amounts={
  payroll:{'Folha mensal':'net','Adiantamentos':'advance','INSS retido':'inss',IRRF:'irrf','FGTS · encargo':'fgts'},
  accounting:{'Débitos':'posted','Créditos':'posted'},
  fiscal:{'Documentos':'sales','Impostos registrados':'das'}
};
const view=page.locator('#moduleContent');
const nav=page.getByRole('navigation',{name:/Rotinas de/});
const section=name=>nav.getByRole('button',{name,exact:true}).click();
const chooseReport=name=>view.getByRole('navigation',{name:'Relatórios disponíveis'}).getByRole('button',{name,exact:true}).click();
const company=page.getByRole('combobox',{name:'Empresa',exact:true});
const month=page.getByLabel('Competência',{exact:true});
const report=async(c,name,values)=>{
  const pending=page.waitForEvent('download');
  await view.getByRole('button',{name:'Exportar CSV'}).click();
  const csv=readFileSync(await (await pending).path(),'utf8');
  const label=csv.split('\r\n')[0];
  assert.ok(label.includes(c.competence)&&label.includes(name),label);
  const table=await view.locator('table').innerText();
  for(const value of values){
    assert.ok(table.includes(brl(value)),name+' tabela '+brl(value));
    assert.ok(csv.includes('"'+brl(value)+'"'),name+' arquivo '+brl(value));
  }
  exportsChecked++;
  return csv;
};
try{
  await page.goto(origin);
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
  // The DB scenarios have already rolled back. Replay their exact scoped responses.
  await page.route(api+'department-dashboard/**',route=>{
    const req=route.request(),url=new URL(req.url()),dept=url.pathname.split('/').at(-1);
    if(!Object.hasOwn(amounts,dept))return route.fulfill({json:[]});
    const params=req.method()==='POST'?req.postDataJSON():Object.fromEntries(url.searchParams);
    const rows=fixtures.filter(r=>r[dept]&&r.competence===params.competence);
    const hit=rows.find(r=>r[dept].company.id===params.establishmentId)??rows[0];
    const json=hit?hit[dept]:{companies:fixtures[0][dept].companies,company:fixtures[0][dept].company,competence:params.competence};
    return route.fulfill({json});
  });
  await page.route(api+'engines/**',route=>route.fulfill({json:[]}));
  await page.route(api+'calculation-defaults',route=>route.fulfill({json:{offices:[],employers:[],partners:[]}}));
  for(const dept of Object.keys(amounts)){
    await page.goto(origin+'/departments/operations?module='+dept);
    await company.waitFor();
    await page.waitForLoadState('networkidle');
    for(const c of cases){
      const entry=fixtures.find(x=>x.company===c.company&&x.competence===c.competence)[dept];
      if(await month.inputValue()!==c.competence)await month.fill(c.competence);
      await view.getByRole('button',{name:'Relatórios',exact:true}).waitFor();
      await page.waitForLoadState('networkidle');
      await company.selectOption(entry.company.id);
      await page.waitForLoadState('networkidle');
      await section('Visão geral');
      assert.equal(await company.inputValue(),entry.company.id);
      assert.equal(await month.inputValue(),c.competence);
      for(const [label,amount] of Object.entries(amounts[dept])){
        const card=view.locator('button').filter({has:page.getByText(label,{exact:true})}).first();
        assert.ok((await card.innerText()).includes(brl(c[amount])),[dept,c.company,c.competence,label,brl(c[amount])].join(' '));
        indicators++;
      }
      await section('Relatórios');
      await chooseReport('Conferência da competência');
      const checks=view.locator('tbody tr');
      const expected=dept==='fiscal'?3:7;
      assert.equal(await checks.count(),expected);
      for(const row of await checks.all()){
        const cells=await row.locator('td').allTextContents();
        assert.equal(cells[2],cells[3],cells.join(' '));
        assert.equal(cells[4],brl(0));
        assert.equal(cells[5],'Confere');
        comparisons++;
      }
      await report(c,entry.company.name,Object.values(amounts[dept]).filter(k=>k!=='advance').map(k=>c[k]));
      if(dept==='payroll'){
        await chooseReport('Por funcionário');
        await report(c,entry.company.name,[c.gross,c.inss,c.irrf,c.fgts,c.deductions,c.net]);
      }
      if(dept==='fiscal'){
        await chooseReport('Apurações e prévias');
        await report(c,entry.company.name,[c.sales,c.das]);
      }
      if(dept==='accounting'){
        await chooseReport('Movimento por conta');
        await report(c,entry.company.name,[c.sales,c.das,c.gross,c.deductions-c.advance,c.net,c.fgts]);
      }
      await section('Todas as empresas');
      const total=await view.locator('tbody tr').last().innerText();
      const keys={payroll:['net','inss','irrf','fgts'],accounting:['posted'],fiscal:['sales','das']}[dept];
      const sums=keys.map(k=>cases.filter(x=>x.competence===c.competence).reduce((n,x)=>n+x[k],0));
      for(const sum of sums)assert.ok(total.includes(brl(sum)),total+' / '+brl(sum));
      await report(c,'Todas as empresas',sums);
      await company.selectOption(entry.company.id);
      await view.getByRole('heading',{name:'Visão geral',exact:true}).waitFor();
      assert.ok(await company.isEnabled());
      console.log(dept,c.company,c.competence,'OK');
    }
    if(dept==='payroll'){
      const labels={MONTHLY:'Folha mensal',THIRTEENTH:'13º salário',VACATION:'Férias',TERMINATION:'Rescisões',PRO_LABORE:'Pró-labore'};
      for(const c of extraPayroll){
        const entry=fixtures.find(x=>x.competence===c.competence&&x.company===c.company).payroll;
        await month.fill(c.competence);
        await page.waitForLoadState('networkidle');
        await company.selectOption(entry.company.id);
        await page.waitForLoadState('networkidle');
        await section('Visão geral');
        const totals=[1,2,3].map(i=>Object.values(c.runs).reduce((n,r)=>n+r[i],0));
        const cards=Object.entries(c.runs).map(([type,r])=>[labels[type],r[0]]);
        cards.push(['INSS retido',totals[0]],['IRRF',totals[1]],['FGTS · encargo',totals[2]]);
        for(const [label,value] of cards){
          const el=view.locator('button').filter({has:page.getByText(label,{exact:true})}).first();
          assert.ok((await el.innerText()).includes(brl(value)),[c.competence,label,brl(value)].join(' '));
          indicators++;
        }
        await section('Relatórios');
        await chooseReport('Por funcionário');
        const csv=await report(c,entry.company.name,Object.values(c.runs).flat());
        const lines=view.locator('tbody tr');
        assert.equal(await lines.count(),entry.runs.length);
        for(const run of entry.runs){
          const [net,inss,irrf,fgts]=c.runs[run.type];
          const expected=[inss,irrf,fgts,net].map(brl);
          const row=lines.filter({hasText:brl(net)});
          const cells=await row.locator('td').allTextContents();
          assert.deepEqual(cells.slice(5,9),expected);
          assert.ok(csv.includes(expected.map(t=>'"'+t+'"').join(';')));
        }
        await chooseReport('Conferência da competência');
        assert.equal(await lines.count(),7);
        assert.equal(await lines.filter({hasText:'Confere'}).count(),7);
        comparisons+=7;
        await report(c,entry.company.name,totals);
        console.log('Pessoal misto',c.competence,'OK');
      }
    }
    // Modify only the in-memory replay. The same page must distinguish an
    // unavailable value from a one-cent difference on a different indicator.
    const target=fixtures.find(f=>f.company==='B'&&f.competence==='2026-01')[dept];
    const row=target.portfolio.find(r=>r.id===target.company.id);
    const [change,omit]={payroll:['inss','fgts'],accounting:['debit','credit'],fiscal:['payable','credits']}[dept];
    row[change]=String(BigInt(row[change])-1n);
    row[omit]=null;
    await month.fill(target.competence);
    await page.waitForLoadState('networkidle');
    await section('Relatórios');
    await chooseReport('Conferência da competência');
    const rows=view.locator('tbody tr');
    const divergence=rows.filter({hasText:'Divergência'});
    assert.equal(await divergence.count(),1,dept);
    assert.equal(await divergence.locator('td').nth(4).textContent(),brl(1));
    const missing=rows.filter({hasText:'Sem base'});
    assert.equal(await missing.count(),1,dept);
    assert.equal(await missing.locator('td').nth(4).textContent(),'—');
    const negativeCsv=await report(target,target.company.name,[1]);
    assert.ok(negativeCsv.includes('"Sem base"')&&negativeCsv.includes('"Divergência"'));
    console.log(dept,'diferença de R$ 0,01 e ausência de base identificadas na tela e no CSV');
  }
  assert.deepEqual(errors,[]);
  console.log({indicators,comparisons,exportsChecked});
}finally{await browser.close();}
