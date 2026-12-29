// Settings lists, department access, suggestions and registration against a disposable copy of the local database.
// Run with: node scripts/check-sieg-disposable.mjs --setup
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';

const root=resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
assert.equal(process.env.ORBE_DISPOSABLE_DATABASE,'yes');
const local=new URL(process.env.DATABASE_URL);
assert.ok(local.hostname==='127.0.0.1'&&local.port&&local.port!=='5432'&&local.pathname==='/orbe');
process.env.ORBE_CNPJ_LOOKUP='off';
process.loadEnvFile(resolve(root,'.env'));
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const load=path=>import('../apps/api/dist/'+path+'.js');
const {TenantDatabaseService}=await load('database/tenant-database.service');
const {signRequestContext}=await load('database/request-context-signature');
const {CalculationDefaultsController}=await load('engines/calculation-defaults.controller');
const {CompanySetupController}=await load('production/company-setup');
const {EstablishmentsService}=await load('portfolio/establishments.service');
const {CompanyLookupController}=await load('portfolio/company-lookup');
const {documentStorageProvider}=await load('production/storage/document-storage.factory');
const db=new TenantDatabaseService(new pg.Pool({connectionString:local.href}));
const defaults=new CalculationDefaultsController(db),setup=new CompanySetupController(db,documentStorageProvider.useFactory());
const companies=new EstablishmentsService(db),lookup=new CompanyLookupController(db);
const user=process.env.ORBE_AUTOMATION_USER_ID,tenant='00000000-0000-4000-8000-000000000001',rollback=new Error('rollback');
const one=async(sql,args=[])=>{const {rows}=await db.query(sql,args);assert.equal(rows.length,1,sql);return rows[0];};
async function as(actor){
  const {issued}=await one("SELECT current_setting('app.context_issued_at') AS issued");
  const ctx=signRequestContext(actor,tenant,issued,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",
    [ctx.userId,ctx.issuedAt,ctx.signature]);
}
async function refused(status,run){
  await db.query('SAVEPOINT refused');
  await assert.rejects(run,error=>{assert.equal(error.status,status,error.message);return true;});
  await db.query('ROLLBACK TO SAVEPOINT refused');
}
const request=id=>({user:{id}});

async function exercise(){
  const all=await defaults.list(),lists=await defaults.options();
  assert.deepEqual(all.departments,['payroll','fiscal','accounting']);
  assert.ok(lists.packs.some(p=>p.department==='fiscal'&&p.rules.length&&p.jurisdictionCode)&&lists.packs.some(p=>p.department==='payroll'&&p.terminations.length));
  assert.ok(lists.accounts.length&&lists.categories.length);
  const office=all.offices.find(o=>o.preferences.fiscalPack&&o.preferences.employerId&&o.preferences.debitAccount);
  assert.ok(office);
  console.log('Listas OK:',lists.packs.length,'pacotes,',lists.accounts.length,'contas');

  const found=await setup.suggestions(office.id);
  assert.ok(found.notes>0&&found.unread===0,JSON.stringify(found));
  assert.equal(found.found.state[0].value,'SP');
  assert.match(found.found.state[0].source,/^NF-e \S+ de \d{2}\/\d{2}\/\d{4}$/);
  assert.equal('cnpj' in found.company,false);
  assert.equal((await defaults.list()).offices.find(o=>o.id===office.id).revision,office.revision);
  await refused(404,()=>setup.suggestions('10000000-0000-4000-8000-000000000099'));
  console.log('Sugestões OK:',found.notes,'notas lidas, nada gravado');

  // A coordinator of the fiscal department only.
  const {id:fiscal}=await one("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  await db.query('SAVEPOINT roles');
  // Someone without the permission to manage rules, when the local data has one.
  const other=(await db.query(`SELECT m.user_id AS id FROM core.tenant_memberships m WHERE m.tenant_id=$1 AND m.status='active' AND NOT EXISTS(
    SELECT 1 FROM core.membership_roles mr JOIN core.role_permissions rp ON rp.role_id=mr.role_id JOIN core.permissions p ON p.id=rp.permission_id
    WHERE mr.tenant_id=m.tenant_id AND mr.user_id=m.user_id AND p.code='engine.rules.manage') LIMIT 1`,[tenant])).rows[0];
  if(other){await as(other.id);await refused(403,()=>defaults.list());console.log('Perfil sem gestão de regras: recusado');}
  await as(fiscal);
  const mine=await defaults.list(),view=mine.offices.find(o=>o.id===office.id);
  assert.deepEqual([mine.departments,mine.employers,mine.partners],[['fiscal'],[],[]]);
  assert.equal(view.preferences.fiscalPack,office.preferences.fiscalPack);
  for(const key of ['employerId','partnerId','proLaboreCents','payrollPack','debitAccount'])assert.equal(key in view.preferences,false,key);
  const short=await defaults.options();
  assert.ok(short.packs.every(p=>p.department==='fiscal')&&!short.accounts.length&&!short.categories.length);
  const body={establishmentId:office.id,revision:view.revision,preferences:{...view.preferences,issCity:'3304557'}};
  await refused(403,()=>defaults.save({...body,preferences:{...body.preferences,debitAccount:'9.99'}},request(fiscal)));
  await refused(400,()=>defaults.save({...body,preferences:{...body.preferences,issCity:'12'}},request(fiscal)));
  const saved=await defaults.save(body,request(fiscal));
  assert.equal(saved.preferences.issCity,'3304557');
  assert.equal('employerId' in saved.preferences,false);
  await refused(409,()=>defaults.save(body,request(fiscal)));
  await as(user);
  const after=(await defaults.list()).offices.find(o=>o.id===office.id);
  assert.deepEqual(after.preferences,{...office.preferences,issCity:'3304557'});
  // The server repeats the checks of the screen for each changed value.
  assert.match(lists.packs[0].validTo,/^\d{4}-\d{2}-\d{2}$/);
  for(const wrong of [{fiscalPack:'NAO-EXISTE'},{payrollPack:'NAO-EXISTE'},{debitAccount:'9.99'},{ruleCode:'NAO-EXISTE'}])
    await refused(400,()=>defaults.save({establishmentId:office.id,revision:after.revision,preferences:{...after.preferences,...wrong}},request(user)));
  const {preferences:kept}=after,{ruleCode:_,taxCode:__,...cleared}=kept;
  const next=await defaults.save({establishmentId:office.id,revision:after.revision,preferences:cleared},request(user));
  assert.deepEqual(next.preferences,cleared);
  const event=await one("SELECT details FROM audit.events WHERE action_code='engine.defaults.saved' AND entity_id=$1 AND details->>'revision'=$2",[office.id,String(next.revision)]);
  assert.ok(event.details.fields.includes('taxCode')&&!JSON.stringify(event.details).includes('3304557'));
  await db.query('ROLLBACK TO SAVEPOINT roles');
  console.log('Acesso por departamento OK: fiscal não vê nem altera folha e contas');

  // One company of the same regime starts empty, another has a different account.
  await db.query('SAVEPOINT batch');
  const peers=all.offices.filter(o=>o.regime===office.regime&&o.id!==office.id).slice(0,2),stranger=all.offices.find(o=>o.regime&&o.regime!==office.regime);
  assert.ok(peers.length===2&&stranger&&office.state);
  const [blank,other2]=peers,common={fiscalPack:office.preferences.fiscalPack,debitAccount:office.preferences.debitAccount};
  const bare=await defaults.save({establishmentId:blank.id,revision:blank.revision,preferences:{}},request(user));
  const item=(o,preferences,revision=o.revision)=>({establishmentId:o.id,revision,preferences});
  const batch=(items,modelId=office.id)=>({modelId,items});
  const revisions=async()=>(await defaults.list()).offices.map(o=>[o.id,o.revision]);
  const before=await revisions();
  await refused(400,()=>defaults.saveBatch(batch([item(stranger,common)]),request(user)));
  await refused(400,()=>defaults.saveBatch(batch([item(office,common)]),request(user)));
  await refused(400,()=>defaults.saveBatch(batch([item(other2,common),item(other2,common)]),request(user)));
  await refused(400,()=>defaults.saveBatch(batch([]),request(user)));
  const foreign=lists.packs.find(p=>p.department==='fiscal'&&p.regime!==office.regime);
  assert.ok(foreign);
  await refused(400,()=>defaults.saveBatch(batch([item(other2,{...common,fiscalPack:foreign.code})]),request(user)));
  await refused(400,()=>defaults.saveBatch(batch([item(blank,{...common,employerId:other2.preferences.employerId},bare.revision)]),request(user)));
  await refused(409,()=>defaults.saveBatch(batch([item(other2,common),item(blank,common,bare.revision+5)]),request(user)));
  assert.deepEqual(await revisions(),before);
  await db.query('SAVEPOINT fiscal_batch');
  await as(fiscal);
  await refused(403,()=>defaults.saveBatch(batch([item(blank,{debitAccount:'9.99'},bare.revision)]),request(fiscal)));
  const only=await defaults.saveBatch(batch([item(other2,{fiscalPack:common.fiscalPack})]),request(fiscal));
  assert.deepEqual(only[0].preferences,{fiscalPack:common.fiscalPack});
  await as(user);
  assert.equal((await defaults.list()).offices.find(o=>o.id===other2.id).preferences.employerId,other2.preferences.employerId);
  await db.query('ROLLBACK TO SAVEPOINT fiscal_batch');
  const done=await defaults.saveBatch(batch([item(blank,common,bare.revision),item(other2,{...other2.preferences,...common})]),request(user));
  assert.deepEqual(done.map(r=>r.id).sort(),[blank.id,other2.id].sort());
  const applied=(await defaults.list()).offices;
  assert.deepEqual(applied.find(o=>o.id===blank.id).preferences,common);
  const trace=await one("SELECT details FROM audit.events WHERE action_code='engine.defaults.saved' AND entity_id=$1 AND details->>'revision'=$2",[blank.id,String(bare.revision+1)]);
  assert.deepEqual([trace.details.modelId,trace.details.fields.sort()],[office.id,['debitAccount','fiscalPack']]);
  await db.query('ROLLBACK TO SAVEPOINT batch');
  console.log('Lote OK: mesmo regime, permissão por departamento, conflito e auditoria');

  const {id:clientAccountId}=await one('SELECT id FROM crm.client_accounts WHERE tenant_id=$1 LIMIT 1',[tenant]);
  const input={clientAccountId,cnpj:'11222333000181',legalName:'Empresa fictícia',taxRegimeCode:'SIMPLES',municipalityCode:'3550308',stateRegistration:'123',cnaes:['6201501','6201501']};
  await refused(400,()=>companies.create({...input,state:'RJ'}));
  const created=await companies.create(input);
  const listed=async()=>(await companies.list()).find(e=>e.id===created.id);
  let row=await listed();
  assert.deepEqual([row.state,row.municipalityCode,row.stateRegistration],['SP','3550308','123']);
  assert.deepEqual((await one('SELECT cnaes FROM core.tax_profiles WHERE establishment_id=$1',[created.id])).cnaes,['6201501']);
  await companies.update(created.id,{municipalRegistration:'456'});
  row=await listed();
  assert.deepEqual([row.municipalityCode,row.stateRegistration,row.municipalRegistration],['3550308','123','456']);
  await companies.update(created.id,{state:'RJ'});
  row=await listed();
  assert.deepEqual([row.state,row.municipalityCode],['RJ',null]);
  await companies.update(created.id,{municipalityCode:'5300108'});
  assert.equal((await listed()).state,'DF');
  await refused(400,()=>companies.update(created.id,{municipalityCode:'9900000'}));
  console.log('Cadastro OK: município e UF coerentes, inscrições e CNAE');

  assert.deepEqual(lookup.status(),{enabled:false});
  await refused(503,()=>lookup.find('11222333000181'));
  console.log('Consulta de CNPJ desligada OK');
}
try{await db.withTenantContext(user,tenant,async()=>{await exercise();throw rollback;});}
catch(error){if(error!==rollback)throw error;console.log('Configuração da empresa OK. Tudo desfeito.');}
finally{await db.onModuleDestroy();}
