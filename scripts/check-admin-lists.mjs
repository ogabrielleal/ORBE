// Lists of the administration forms against a disposable copy of the local database.
// Run with: node scripts/check-sieg-disposable.mjs --admin
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';

const root=resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
assert.equal(process.env.ORBE_DISPOSABLE_DATABASE,'yes');
const local=new URL(process.env.DATABASE_URL);
assert.ok(local.hostname==='127.0.0.1'&&local.port&&local.port!=='5432'&&local.pathname==='/orbe');
process.loadEnvFile(resolve(root,'.env'));
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const load=path=>import('../apps/api/dist/'+path+'.js');
const {TenantDatabaseService}=await load('database/tenant-database.service');
const {FoundationService}=await load('admin/foundation.service');
const {PlatformAdminService}=await load('admin/platform-admin.service');
const {TechnologyService}=await load('technology/technology.service');
// Dates come as text, as in the API.
const types=new pg.TypeOverrides();types.setTypeParser(pg.types.builtins.DATE,'text',value=>value);
const db=new TenantDatabaseService(new pg.Pool({connectionString:local.href,types}));
const office=new FoundationService(db),platform=new PlatformAdminService(db),technology=new TechnologyService(db);
const user=process.env.ORBE_AUTOMATION_USER_ID,tenant='00000000-0000-4000-8000-000000000001',rollback=new Error('rollback');
const one=async(sql,args=[])=>{const {rows}=await db.query(sql,args);assert.equal(rows.length,1,sql);return rows[0];};

async function exercise(){
  const project=await office.createOnboardingProject({projectCode:'TESTE-LISTAS',title:'Implantação fictícia'},user);
  const [item]=await office.listChecklist(project.id);
  assert.ok(item&&'evidenceDocumentId' in item);
  const dueAt='2027-01-15';
  await office.updateChecklistItem(item.id,{status:'in_progress',assignedUserId:user,dueAt,notes:'Conferir'});
  const saved=(await office.listChecklist(project.id)).find(i=>i.id===item.id);
  assert.deepEqual([saved.status,saved.assignedUserId,saved.dueAt,saved.notes],['in_progress',user,dueAt,'Conferir']);

  const batch=await office.createMigrationBatch(project.id,{entityType:'employees',fileName:'colaboradores.csv'},user);
  await office.updateMigrationBatch(batch.id,{status:'failed',totalRows:3,validRows:2,invalidRows:1,errorReport:['Linha 2 sem data']});
  const [listed]=await office.listMigrationBatches(project.id);
  assert.deepEqual([listed.id,listed.entityType,listed.invalidRows,listed.errorReport],[batch.id,'employees',1,['Linha 2 sem data']]);
  assert.deepEqual(await office.listMigrationBatches('10000000-0000-4000-8000-000000000099'),[]);
  console.log('Checklist e lotes OK');

  await office.updateMigrationBatch(batch.id,{status:'completed',totalRows:3,validRows:3,invalidRows:0});
  await db.query("UPDATE ops.onboarding_checklist_items SET status='waived' WHERE tenant_id=$1 AND project_id=$2",[tenant,project.id]);
  await office.updateProjectStatus(project.id,{status:'pilot'});
  const asked=await office.requestGoLive(project.id,user);
  assert.equal((await office.listGoLiveApprovals()).find(a=>a.id===asked.id)?.title,'Implantação fictícia');
  await office.decideGoLive(asked.id,user,{decision:'rejected'});
  assert.ok(!(await office.listGoLiveApprovals()).some(a=>a.id===asked.id));
  console.log('Pedidos de Go-live OK: só os pendentes');

  const {id:active}=await one("SELECT core.admin_grant_support($1,$2,'Teste de lista',now()+interval '1 day') AS id",[tenant,user]);
  const grants=await office.listSupportGrants();
  assert.deepEqual(Object.keys(grants.find(g=>g.id===active)).sort(),['expiresAt','fullName','id']);
  await db.query('SELECT core.admin_revoke_support($1)',[active]);
  assert.ok(!(await office.listSupportGrants()).some(g=>g.id===active));
  console.log('Autorizações de suporte OK: só as vigentes');
}
try{
  await db.withTenantContext(user,tenant,async()=>{await exercise();throw rollback;}).catch(error=>{if(error!==rollback)throw error;});
  const people=await platform.listUsers(user);
  assert.ok(people.some(p=>p.id===user));
  assert.ok(people.every(p=>Object.keys(p).sort().join()==='email,fullName,id'));
  const report=await technology.createReport(user,{code:'orbe.platform.summary',name:'Relatório fictício',sourceDomain:'platform'}).catch(()=>null);
  const reports=await technology.listReports(user);
  assert.ok(reports.length&&(!report||reports.some(r=>r.id===report.id)));
  assert.ok(reports.every(r=>Object.keys(r).sort().join()==='code,id,name'));
  const stranger='10000000-0000-4000-8000-000000000098';
  for(const run of [()=>platform.listUsers(stranger),()=>technology.listReports(stranger)])await assert.rejects(run,error=>error.status===403);
  console.log('Usuários e relatórios OK:',people.length,'pessoas visíveis; quem não administra a plataforma é recusado');
  console.log('Listas da administração OK.');
}finally{await db.onModuleDestroy();}
