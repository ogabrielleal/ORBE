// Product memory against a disposable copy of the local database. Everything is rolled back.
// Run with: node scripts/check-sieg-disposable.mjs --memory
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';

const root=resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
assert.equal(process.env.ORBE_DISPOSABLE_DATABASE,'yes');
assert.equal(process.env.NODE_ENV,'test');
const local=new URL(process.env.DATABASE_URL);
assert.ok(local.hostname==='127.0.0.1'&&local.port&&local.port!=='5432'&&local.pathname==='/orbe');
process.loadEnvFile(resolve(root,'.env'));
const require=createRequire(new URL('../apps/api/package.json',import.meta.url));
const pg=require('pg');
const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
const {signRequestContext}=await import('../apps/api/dist/database/request-context-signature.js');
const {EnginesService}=await import('../apps/api/dist/engines/engines.service.js');
const {PayrollPiiCryptoService}=await import('../apps/api/dist/engines/payroll/pii-crypto.service.js');
const {DepartmentDashboardController}=await import('../apps/api/dist/engines/department-dashboard.controller.js');
const types=new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const pool=new pg.Pool({connectionString:local.href,types});
const db=new TenantDatabaseService(pool),engine=new EnginesService(db,new PayrollPiiCryptoService());
const dashboard=new DepartmentDashboardController(db,engine);
const user=process.env.ORBE_AUTOMATION_USER_ID,tenant='00000000-0000-4000-8000-000000000001';
const rollback=new Error('rollback');
const competence='2026-09';
const one=async(sql,args=[])=>{const {rows}=await db.query(sql,args);assert.equal(rows.length,1,sql);return rows[0];};
async function as(actor){
  const issuedAt=(await one("SELECT current_setting('app.context_issued_at') AS issued")).issued;
  const ctx=signRequestContext(actor,tenant,issuedAt,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",
    [ctx.userId,ctx.issuedAt,ctx.signature]);
}
async function refused(code,run){
  await db.query('SAVEPOINT refused');
  await assert.rejects(run,error=>{assert.equal(error.code??error.status,code,error.message);return true;});
  await db.query('ROLLBACK TO SAVEPOINT refused');
}

async function exercise(){
  const {id:reviewer}=await one("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  assert.notEqual(user,reviewer);
  const review=async run=>{await as(reviewer);try{return await run();}finally{await as(user);}};
  const companies=(await db.query(`SELECT e.id,e.cnpj FROM core.establishments e JOIN engine.calculation_defaults d ON d.tenant_id=e.tenant_id AND d.establishment_id=e.id
    WHERE e.tenant_id=$1 AND e.status='active' AND d.preferences->>'regimeCode'='SIMPLES' AND d.preferences->>'fiscalPack' IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM tax.period_closures c WHERE c.tenant_id=e.tenant_id AND c.establishment_id=e.id AND c.competence=$2)
      AND NOT EXISTS(SELECT 1 FROM accounting.period_closures c WHERE c.tenant_id=e.tenant_id AND c.establishment_id=e.id AND c.competence=$2)
      AND NOT EXISTS(SELECT 1 FROM tax.assessments t WHERE t.tenant_id=e.tenant_id AND t.establishment_id=e.id AND t.competence=$2)
    ORDER BY e.cnpj LIMIT 2`,[tenant,competence])).rows;
  assert.equal(companies.length,2);
  let number=0;
  async function add(company,{ncm='22030000',destination='SP',cfop='5102',synced=true,description='CANETA ESF AZUL'}={}){
    const source=await one(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,uploaded_by,scan_status)
      SELECT $1,'qa/'||k,'qa.xml','application/xml',10,encode(sha256(convert_to(k,'UTF8')),'hex'),$2,'clean'
      FROM (SELECT gen_random_uuid()::text AS k) x RETURNING id,sha256`,[tenant,user]);
    const documentKey='352609'+company.cnpj.replace(/\D/g,'')+String(++number).padStart(24,'0');
    const batch=await engine.createFiscalDocumentBatch(user,{establishmentId:company.id,competence,documents:[{sourceDocumentId:source.id,contentHash:source.sha256,
      documentType:'NFE',documentKey,issuedAt:competence+'-10',competence,grossAmountCents:'1000',documentNumber:String(number),issuerCnpj:company.cnpj,
      normalizedPayload:{xmlOrigin:true,crt:'1',items:[{description,sku:'P-1',direction:'SAIDA',grossCents:'1000',
        metadata:{operation:'REVENDA',cfop,ncm,csosn:'102',origin:'SP',destination}}]}}]});
    if(synced)await db.query(`INSERT INTO integration.sieg_files(tenant_id,establishment_id,document_key,model,source_id,kind,outcome)
      VALUES($1,$2,$3,'NFE',$4,'document','received')`,[tenant,company.id,documentKey,source.id]);
    return (await one('SELECT id FROM tax.fiscal_documents WHERE batch_id=$1',[batch.id])).id;
  }
  const [a,b]=companies;
  const view=async(company,id)=>(await dashboard.fiscal({establishmentId:company.id,competence})).documents.find(d=>d.id===id);
  const item=async(company,id)=>(await view(company,id)).analysis.items[0];
  const fix=[{index:1,field:'ncm',before:'22030000',after:'96081000'}];
  const reason='Conferido com o cadastro do produto e a NCM 9608.10.00';
  const validate=async(company,id,{corrections=fix,reasons={},remember}={})=>{
    const {key}=(await view(company,id)).analysis;
    return engine.reviewFiscalDocument(user,id,'validated',reason,corrections,{key,reasons},remember);
  };

  const first=await add(a),second=await add(a),elsewhere=await add(a,{destination:'RJ',cfop:'6102'}),other=await add(b);
  const before=await item(a,first);
  assert.ok(before.issues.some(t=>/capítulo 96/.test(t)),before.issues.join(' | '));
  await refused(400,()=>validate(a,first,{remember:[1]}));
  await refused(409,()=>validate(a,first,{corrections:[{...fix[0],after:'99999999'}],reasons:{1:reason},remember:[1]}));
  const saved=await validate(a,first,{reasons:{1:reason},remember:[1]});
  assert.deepEqual(saved.remembered,{created:1,existing:0});
  const [pending]=await engine.productDecisions(user,a.id);
  assert.equal(pending.status,'pending');assert.equal(pending.mine,true);assert.equal(pending.codes.ncm,'96081000');
  assert.ok(!(await item(a,second)).evidence.some(e=>e.memory),'Uma decisão pendente não pode ser usada');

  await refused(403,()=>engine.reviewProductDecision(user,pending.id,{decision:'approved'}));
  await refused('23514',()=>db.query("UPDATE tax.product_decisions SET status='active',reviewed_by=created_by,reviewed_at=now() WHERE id=$1",[pending.id]));
  await refused('42501',()=>db.query("UPDATE tax.product_decisions SET codes='{\"ncm\":\"40169200\"}' WHERE id=$1",[pending.id]));
  await refused('42501',()=>db.query('DELETE FROM tax.product_decisions WHERE id=$1',[pending.id]));
  await refused(400,()=>review(()=>engine.reviewProductDecision(reviewer,pending.id,{decision:'rejected'})));
  await as(user);
  assert.equal((await review(()=>engine.reviewProductDecision(reviewer,pending.id,{decision:'approved'}))).status,'active');
  await refused(409,()=>engine.reviewProductDecision(user,pending.id,{decision:'approved'}));

  const known=await item(a,second);
  assert.deepEqual(known.issues,[]);assert.deepEqual(known.changes,fix);assert.ok(known.evidence[0].memory);
  assert.match((await item(a,elsewhere)).issues.join(' | '),/mudou: UF de destino/);
  assert.ok(!(await item(b,other)).evidence.some(e=>e.memory),'A decisão não passa para outra empresa');
  assert.deepEqual((await engine.productDecisions(user,b.id)),[]);
  await validate(a,second);
  const payload=(await one('SELECT normalized_payload AS p,status FROM tax.fiscal_documents WHERE id=$1',[second]));
  assert.equal(payload.status,'validated');assert.equal(payload.p.items[0].metadata.ncm,'96081000');
  assert.equal(payload.p.siegReview.decisions[0].accepted,true);

  // A manual upload shows the same analysis and can also teach, without the mandatory review of the synchronisation.
  const manual=await add(a,{synced:false,description:'BORRACHA ESC',ncm:'40169200'});
  assert.ok((await view(a,manual)).analysis);
  assert.equal((await engine.reviewFiscalDocument(user,manual,'validated',reason,undefined,undefined,[1])).remembered.created,1);
  await refused(400,()=>engine.endProductDecision(user,pending.id,{reason:''}));
  await engine.endProductDecision(user,pending.id,{reason:'Produto reformulado'});
  const third=await add(a);
  assert.ok(!(await item(a,third)).evidence.some(e=>e.memory),'A decisão encerrada não pode ser usada');
  const again=await validate(a,third,{reasons:{1:reason},remember:[1,1]});
  assert.deepEqual(again.remembered,{created:1,existing:0});
  const events=(await db.query("SELECT action_code FROM audit.events WHERE action_code LIKE 'fiscal.product_decision.%'"));
  assert.ok(events.rowCount>=5);
  await db.query("SELECT set_config('app.tenant_id',gen_random_uuid()::text,true)");
  assert.equal((await db.query('SELECT 1 FROM tax.product_decisions')).rowCount,0,'Outro escritório não enxerga as decisões');
  throw rollback;
}
try{
  assert.match(process.env.ORBE_SIEG_QA_ID??'',/^orbe-qa-[a-f0-9]{12}$/);
  const marker=await pool.query("SELECT shobj_description(oid,'pg_database') AS tag FROM pg_database WHERE datname=current_database()");
  assert.equal(marker.rows[0].tag,process.env.ORBE_SIEG_QA_ID,'Banco sem identificação de teste');
  await db.withTenantContext(user,tenant,exercise);
}catch(error){
  if(error!==rollback)throw error;
  console.log('Memória por produto · proposta, segunda aprovação, reuso, condições, isolamento e encerramento conferidos. Rollback feito.');
}finally{await pool.end();}
