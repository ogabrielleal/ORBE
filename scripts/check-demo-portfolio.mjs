// Read-only checks for the fresh test portfolio. Run with both local servers online.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {companies,months} from './lib/demo-documents.mjs';
process.loadEnvFile(resolve(import.meta.dirname,'../.env'));
const origin='http://localhost:3000';
const api='http://localhost:3001/api/v1/tenants/current/department-dashboard/';
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
try{
  const page=await browser.newPage({locale:'pt-BR'});
  await page.goto(origin+'/inicio');
  await page.locator('#username').waitFor();
  assert.equal(new URL(page.url()).origin,'http://localhost:8080');
  await page.locator('#username').fill(process.env.ORBE_DEV_USER_EMAIL);
  await page.locator('#password').fill(process.env.ORBE_DEV_USER_PASSWORD);
  await page.locator('#kc-login').click();
  await page.getByRole('button',{name:'Sair',exact:true}).waitFor();
  const picker=page.getByRole('combobox',{name:'Empresa',exact:true});
  for(const module of ['fiscal','payroll','accounting']){
    const response=page.waitForResponse(res=>res.url().split('?')[0]===api+module&&res.request().method()!=='OPTIONS');
    await page.goto(origin+'/departments/operations?module='+module+'&competence='+months[0]);
    const initial=await response;
    assert.ok(initial.ok(),module+' HTTP '+initial.status());
    const overview=await initial.json();
    // The companies of Bahia are optional and have their own check.
    const listed=overview.companies.filter(c=>companies.some(x=>x.cnpj===c.cnpj));
    assert.equal(listed.length,companies.length);
    await picker.waitFor();
    await page.locator('#moduleContent').getByRole('button',{name:'Relatórios',exact:true}).waitFor();
    const headers=await initial.request().allHeaders();
    const scope={authorization:headers.authorization,'x-tenant-id':headers['x-tenant-id']};
    for(const {id,cnpj} of listed){
      const company=companies.find(c=>c.cnpj===cnpj);
      assert.ok(company);
      for(const competence of module==='fiscal'?months:[months[0]]){
        const params={establishmentId:id,competence};
        const res=module==='fiscal'?await page.request.post(api+module,{headers:scope,data:params}):
          await page.request.get(api+module,{headers:scope,params});
        assert.ok(res.ok(),module+' '+company.name+' HTTP '+res.status());
        const body=await res.json();
        assert.equal(body.company.id,id);
        assert.equal(body.competence,competence);
        if(module==='fiscal'){
          assert.equal(body.documents.length,30);
          assert.equal(body.fiscal.regime,company.regime);
          assert.equal(body.fiscal.batches,2);
          if(competence===months[0]){
            for(const tax of company.regime==='SIMPLES'?['DAS']:['IBS','CBS'])
              assert.ok(body.fiscal.taxes.some(t=>t.code===tax&&t.status!=='preview'&&Number(t.tax)>0));
          }
        }else if(module==='payroll'){
          assert.equal(body.staff.length,6);
          assert.equal(body.runs[0].items.length,6);
        }else assert.equal(body.accounting.posted,1);
      }
    }
    console.log(module,companies.length,'empresas verificadas');
  }
}finally{await browser.close();}
