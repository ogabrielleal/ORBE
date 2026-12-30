// Fictitious companies of Bahia, with invoices of January and February 2027. Local development only.
// Without --apply everything is undone at the end. Existing companies and records are never changed.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {chromium} from 'playwright';

const root=resolve(import.meta.dirname,'..'),apply=process.argv.includes('--apply');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const local=new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1'].includes(local.hostname)&&local.pathname==='/orbe'&&['development','test',undefined].includes(process.env.NODE_ENV)&&
  (process.env.ORBE_DOCUMENT_STORAGE_DRIVER??'local')==='local','Use apenas o ambiente local de desenvolvimento.');
process.env.ORBE_ANTIVIRUS_MODE='clamav';
process.env.ORBE_CLAMAV_HOST='127.0.0.1';
const load=path=>import('../apps/api/dist/'+path+'.js');
const {TenantDatabaseService}=await load('database/tenant-database.service');
const {signRequestContext}=await load('database/request-context-signature');
const {EnginesService}=await load('engines/engines.service');
const {PayrollPiiCryptoService}=await load('engines/payroll/pii-crypto.service');
const {CalculationDefaultsController}=await load('engines/calculation-defaults.controller');
const {LocalDocumentStorage}=await load('production/storage/local-document.storage');
const {ClamAvScannerService}=await load('production/antivirus/clamav-scanner.service');
const {ProductionService}=await load('production/production.service');
const {PortfolioAdminService}=await load('portfolio/portfolio-admin.service');
const {parser}=await import('./lib/demo-portfolio.mjs');
const {installBahia}=await import('./lib/demo-bahia.mjs');
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const types=new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const pool=new pg.Pool({connectionString:local.href,types}),db=new TenantDatabaseService(pool);
const tenant='00000000-0000-4000-8000-000000000001',user=process.env.ORBE_AUTOMATION_USER_ID;
const one=async(sql,args=[])=>{const {rows}=await db.query(sql,args);assert.equal(rows.length,1,'Registro local indisponível ou ambíguo.');return rows[0];};
const as=async actor=>{
  const ctx=signRequestContext(actor,tenant,(await one("SELECT current_setting('app.context_issued_at') AS issued")).issued,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",[ctx.userId,ctx.issuedAt,ctx.signature]);
};
const storage=new LocalDocumentStorage(),created=[],rollback=new Error('rollback');
const documents=new ProductionService(db,{driver:storage.driver,delete:path=>storage.delete(path),
  async put(...args){const path=await storage.put(...args);created.push(path);return path;}},new ClamAvScannerService());
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
try{
  const parse=await parser(root,browser);
  await db.withTenantContext(user,tenant,async()=>{
    const count=await installBahia({db,one,tenant,user,as,documents,parse,engine:new EnginesService(db,new PayrollPiiCryptoService()),
      defaults:new CalculationDefaultsController(db),profiles:new PortfolioAdminService(db)});
    if(count)console.log(count,'notas fictícias',apply?'gravadas.':'conferidas.');
    if(!apply)throw rollback;
  });
}catch(error){
  // Only files created now and without a record after the rollback.
  if(created.length)await db.withTenantContext(user,tenant,async()=>{
    for(const path of created)if(!(await db.query('SELECT 1 FROM docs.documents WHERE tenant_id=$1 AND storage_key=$2',[tenant,path])).rowCount)await storage.delete(path);
  });
  if(error!==rollback)throw error;
  console.log('Simulação concluída. Tudo desfeito. Use --apply para gravar no banco local.');
}finally{await browser.close();await pool.end();}
