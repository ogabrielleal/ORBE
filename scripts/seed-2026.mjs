// Local development only. The portfolio and the two closing controls are separate fixtures.
// No production endpoints, transmissions, payment orders or changes to existing records.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {verify2026,periods,periodReference} from './verify-2026.mjs';

const root=resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const local=new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1'].includes(local.hostname)&&local.pathname==='/orbe'&&
  ['development','test',undefined].includes(process.env.NODE_ENV)&&
  (process.env.ORBE_DOCUMENT_STORAGE_DRIVER??'local')==='local','Use apenas o ambiente local de desenvolvimento.');
// Enable the bundled scanner in this script even if normal local uploads have scanning disabled.
process.env.ORBE_ANTIVIRUS_MODE='clamav';
process.env.ORBE_CLAMAV_HOST='127.0.0.1';
const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
const {signRequestContext}=await import('../apps/api/dist/database/request-context-signature.js');
const {EnginesService}=await import('../apps/api/dist/engines/engines.service.js');
const {PayrollPiiCryptoService}=await import('../apps/api/dist/engines/payroll/pii-crypto.service.js');
const {DepartmentDashboardController}=await import('../apps/api/dist/engines/department-dashboard.controller.js');
const {CalculationDefaultsController}=await import('../apps/api/dist/engines/calculation-defaults.controller.js');
const {LocalDocumentStorage}=await import('../apps/api/dist/production/storage/local-document.storage.js');
const {ClamAvScannerService}=await import('../apps/api/dist/production/antivirus/clamav-scanner.service.js');
const {ProductionService}=await import('../apps/api/dist/production/production.service.js');
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const types=new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const pool=new pg.Pool({connectionString:local.href,types});
const db=new TenantDatabaseService(pool);
const engine=new EnginesService(db,new PayrollPiiCryptoService());
const dashboard=new DepartmentDashboardController(db,engine);
const defaults=new CalculationDefaultsController(db);
const tenant='00000000-0000-4000-8000-000000000001';
const user=process.env.ORBE_AUTOMATION_USER_ID;
const key='DEMO26-';
const portfolio=process.argv.includes('--portfolio');
const companies={
  A:{name:'Controle A · Teste ORBE',cnpj:'99002601000109'},
  B:{name:'Controle B · Teste ORBE',cnpj:'99002602000145'}
};
const accounts={
  cash:['T26.1.01','Caixa'],advance:['T26.1.02','Adiantamentos ao pessoal'],
  tax:['T26.2.01','Simples Nacional a recolher'],payable:['T26.2.02','Remuneração a pagar'],
  retained:['T26.2.03','INSS e IRRF retidos'],fgts:['T26.2.04','FGTS a recolher'],
  sales:['T26.3.01','Receita de vendas'],das:['T26.3.02','Simples Nacional sobre vendas'],
  salary:['T26.4.01','Remunerações e verbas de pessoal'],fund:['T26.4.02','Despesa de FGTS']
};
const one=async(sql,args=[])=>{
  const {rows}=await db.query(sql,args);
  assert.equal(rows.length,1,'Registro local indisponível ou ambíguo.');
  return rows[0];
};
const as=async actor=>{
  const issuedAt=(await one("SELECT current_setting('app.context_issued_at') AS issued")).issued;
  const ctx=signRequestContext(actor,tenant,issuedAt,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",
    [ctx.userId,ctx.issuedAt,ctx.signature]);
  assert.equal((await one('SELECT core.current_user_id() AS id')).id,actor);
};
const storage=new LocalDocumentStorage();
const created=[];
const documents=new ProductionService(db,{
  driver:storage.driver,
  async put(...args){const path=await storage.put(...args);created.push(path);return path;},
  delete:path=>storage.delete(path)
},new ClamAvScannerService());

async function upload(c,tag){
  const content=Buffer.from(JSON.stringify({tipo:'Movimento sintético sem valor fiscal',chave:tag,
    empresa:companies[c.company].name,competencia:c.competence,operacao:'REVENDA',vendasCentavos:c.sales,
    receita12MesesCentavos:c.rbt},null,2));
  const file=await documents.uploadDocument(user,{fileName:tag+'.json',mediaType:'application/json',
    departmentCode:'FISCAL',classification:'internal',base64:content.toString('base64')});
  assert.ok(!file.duplicate);
  assert.equal(file.sha256,createHash('sha256').update(content).digest('hex'));
  return file;
}

async function install(){
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[tenant+':orbe-demo-2026']);
  if(portfolio){
    const {installPortfolio}=await import('./lib/demo-portfolio.mjs');
    return installPortfolio({db,one,tenant,user,as,engine,defaults,documents,storage,root});
  }
  const existing=await db.query('SELECT id,cnpj,legal_name AS name FROM core.establishments WHERE tenant_id=$1 AND (cnpj=ANY($2) OR legal_name=ANY($3))',
    [tenant,Object.values(companies).map(c=>c.cnpj),Object.values(companies).map(c=>c.name)]);
  if(existing.rowCount){
    assert.equal(existing.rowCount,2,'Há cadastro prévio incompleto. Dados preservados.');
    for(const [letter,c] of Object.entries(companies)){
      const found=existing.rows.find(v=>v.cnpj===c.cnpj&&v.name===c.name);
      assert.ok(found,'Cadastro em conflito. Dados preservados.');
      await one('SELECT id FROM payroll.employers WHERE tenant_id=$1 AND establishment_id=$2 AND payroll_code=$3',[tenant,found.id,key+letter]);
    }
    console.log('Empresas existentes preservadas. Conferindo as competências.');
    return;
  }
  const {id:reviewer}=await one("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  assert.notEqual(reviewer,user);
  async function rules(departmentCode,config){
    const fiscal=departmentCode==='FISCAL';
    const code=fiscal?'DEMO26-DAS':'DEMO26-FOLHA';
    const pack=await engine.createRulePack(user,{code,departmentCode,
      name:fiscal?'Teste ORBE · Comércio, Anexo I':'Teste ORBE · Pessoal 2026',
      ...(fiscal?{regimeCode:'SIMPLES',jurisdictionType:'FEDERAL',jurisdictionCode:'BR'}:{})});
    const sources=fiscal?[['Simples Nacional · Anexo I','https://planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm']]:[
      ['INSS','https://www.gov.br/inss/pt-br/direitos-e-deveres/inscricao-e-contribuicao/tabela-de-contribuicao-mensal'],
      ['IRRF','https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026']];
    const version=await engine.createRuleVersion(user,pack.id,{versionNumber:1,validFrom:'2026-01-01',validTo:'2026-12-31',
      rules:{schemaVersion:1,...config},sourceReferences:sources.map(([title,url])=>({title,url,checkedAt:new Date().toISOString().slice(0,10)}))});
    await as(reviewer);
    try{await engine.approveRuleVersion(reviewer,version.id);}finally{await as(user);}
    await engine.activateRuleVersion(user,version.id);
    return code;
  }
  const example=file=>JSON.parse(readFileSync(resolve(root,'docs/examples/department-engines',file),'utf8'));
  const {directory,chart,payrollPack,fiscalPack}=await verify2026({db,one,engine,tenant,user,as,reviewer,
    dashboard,example,rules,root,key,seed:{companies,accounts,upload}});
  const {offices,partners}=await defaults.list();
  for(const [letter,{id,employerId}] of Object.entries(directory)){
    const {preferences,revision}=offices.find(o=>o.id===id);
    const partner=partners.find(p=>p.employerId===employerId);
    await defaults.save({establishmentId:id,revision,preferences:{...preferences,employerId,payrollPack,fiscalPack,
      categoryCode:'CLT',advancePercent:letter==='A'?'25':'20',terminationCode:'EXEMPLO_REVISAO',taxCode:'DAS',
      debitAccount:chart.cash,creditAccount:chart.sales,debitAccountCode:chart.das,creditAccountCode:chart.tax,
      salaryExpenseAccount:chart.salary,employerChargeExpenseAccount:chart.fund,netPayableAccount:chart.payable,
      deductionsPayableAccount:chart.retained,employerChargesPayableAccount:chart.fgts,advanceAccount:chart.advance,
      ...(partner?{partnerId:partner.id,proLaboreCents:'600000'}:{})}},{user:{id:user}});
  }
}

async function verifyStored(){
  const chart=Object.fromEntries(Object.entries(accounts).map(([name,[code]])=>[name,code]));
  const reports=[];
  let checked=0;
  for(const c of periods){
    const letter=c.company;
    const company=companies[letter];
    const row=await one(`SELECT e.id,p.payroll_code AS "payrollCode",d.sha256,d.storage_key AS path
      FROM core.establishments e JOIN payroll.employers p ON p.tenant_id=e.tenant_id AND p.establishment_id=e.id
      JOIN tax.fiscal_documents f ON f.tenant_id=e.tenant_id AND f.establishment_id=e.id
      JOIN docs.documents d ON d.tenant_id=f.tenant_id AND d.id=f.source_document_id
      WHERE e.tenant_id=$1 AND e.cnpj=$2 AND e.legal_name=$3 AND p.payroll_code=$4 AND f.competence=$5
        AND e.status='active' AND f.status='validated' AND d.scan_status='clean' AND d.status='active' AND d.sha256=f.content_hash`,
      [tenant,company.cnpj,company.name,key+letter,c.competence]);
    assert.equal(createHash('sha256').update(await storage.get(row.path)).digest('hex'),row.sha256);
    const reference=periodReference(c,row,chart);
    const result=await engine.compareClosedPeriod({establishmentId:row.id,competence:c.competence,reference});
    assert.deepEqual(result.differences,[]);
    checked+=result.checked;
    reports.push({letter,reference});
  }
  console.log('Conferência após gravação',reports.length,'competências por empresa e período,',checked,'valores.');
  return reports;
}

try{
  try{
    await db.withTenantContext(user,tenant,install);
  }catch(error){
    // Delete only new files which have no corresponding document after rollback.
    if(created.length)await db.withTenantContext(user,tenant,async()=>{
      for(const path of created){
        const {rowCount}=await db.query('SELECT 1 FROM docs.documents WHERE tenant_id=$1 AND storage_key=$2',[tenant,path]);
        if(!rowCount)await storage.delete(path);
      }
    });
    throw error;
  }
  if(!portfolio){
    const references=await db.withTenantContext(user,tenant,verifyStored);
    // A disposable copy keeps its references next to its temporary document storage.
    const dir=process.env.ORBE_DISPOSABLE_DATABASE==='yes'?resolve(process.env.ORBE_DOCUMENT_STORAGE_PATH,'controle-2026'):resolve(root,'var/controle-2026');
    await mkdir(dir,{recursive:true});
    for(const {letter,reference} of references){
      const output=resolve(dir,'controle-'+letter+'-'+reference.competence+'.json');
      try{await writeFile(output,JSON.stringify(reference,null,2)+'\n',{flag:'wx'});}
      catch(error){if(error.code!=='EEXIST')throw error;assert.deepEqual(JSON.parse(readFileSync(output,'utf8')),reference);}
    }
    console.log('Referências para comparar no Contábil em',dir);
  }
}finally{await pool.end();}
