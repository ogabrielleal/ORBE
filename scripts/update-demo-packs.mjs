// Version 2 of the three fictitious fiscal packs, with rules for purchases. Local development only.
// Without --apply everything is rolled back. Only the TESTE26 packs change; assessments and documents stay as they are.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';

const root=resolve(import.meta.dirname,'..'),apply=process.argv.includes('--apply');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const local=new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1'].includes(local.hostname)&&local.pathname==='/orbe'&&['development','test',undefined].includes(process.env.NODE_ENV),'Use apenas o ambiente local.');
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const load=path=>import('../apps/api/dist/'+path+'.js');
const {TenantDatabaseService}=await load('database/tenant-database.service');
const {signRequestContext}=await load('database/request-context-signature');
const {EnginesService}=await load('engines/engines.service');
const {PayrollPiiCryptoService}=await load('engines/payroll/pii-crypto.service');
const {batchItems}=await load('engines/fiscal/batch-items');
const {calculateFiscal}=await load('engines/fiscal/fiscal.engine');
const {fiscalRules}=await import('./lib/demo-portfolio.mjs');
const types=new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const db=new TenantDatabaseService(new pg.Pool({connectionString:local.href,types})),engine=new EnginesService(db,new PayrollPiiCryptoService());
const user=process.env.ORBE_AUTOMATION_USER_ID,tenant='00000000-0000-4000-8000-000000000001',rollback=new Error('rollback');
const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
async function as(actor){
  const [{issued}]=await rows("SELECT current_setting('app.context_issued_at') AS issued");
  const ctx=signRequestContext(actor,tenant,issued,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",
    [ctx.userId,ctx.issuedAt,ctx.signature]);
}
const purchase=rule=>['COMPRA','SERVICO_TOMADO'].includes(rule.match?.operation);
const counts=async()=>(await rows(`SELECT (SELECT count(*) FROM tax.assessments WHERE tenant_id=$1)::int AS assessments,
  (SELECT count(*) FROM tax.fiscal_documents WHERE tenant_id=$1)::int AS documents,(SELECT count(*) FROM engine.rule_versions WHERE tenant_id=$1)::int AS versions`,[tenant]))[0];

async function update(){
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[tenant+':orbe-demo-2026']);
  const [{id:reviewer}]=await rows("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  assert.ok(reviewer&&reviewer!==user);
  const before=await counts();
  for(const regime of ['SIMPLES','PRESUMIDO','REAL']){
    const code='TESTE26-'+regime,rules=fiscalRules(regime);
    const versions=await rows(`SELECT p.id,v.version_number AS number,v.status,v.valid_from AS "from",v.valid_to AS "to",v.rules_json AS rules,v.source_references AS sources
      FROM engine.rule_packs p JOIN engine.rule_versions v ON v.tenant_id=p.tenant_id AND v.rule_pack_id=p.id WHERE p.tenant_id=$1 AND p.code=$2`,[tenant,code]);
    assert.equal(versions.length,1,code+' já tem outra versão. Nada foi alterado.');
    const [old]=versions;
    assert.deepEqual([old.number,old.status,old.from,old.to],[1,'active','2026-01-01','2026-12-31'],code);
    // Nothing but the purchase rules may differ from the version in use.
    const byCode=list=>[...list].sort((a,b)=>a.code<b.code?-1:1);
    assert.deepEqual(byCode(rules.filter(r=>!purchase(r))),byCode(old.rules.rules),code+' tem regras diferentes da carga original.');
    const version=await engine.createRuleVersion(user,old.id,{versionNumber:2,validFrom:'2026-10-01',validTo:'2026-12-31',
      rules:{...old.rules,rules},sourceReferences:old.sources});
    await as(reviewer);
    try{await engine.approveRuleVersion(reviewer,version.id);}finally{await as(user);}
    await engine.activateRuleVersion(user,version.id);
    console.log(code,'versão 2:',rules.length,'regras,',rules.filter(purchase).length,'de entrada');
  }
  // Purchase lots already validated must fit the new version. Calculated in memory only.
  const lots=await rows(`SELECT b.id,e.tax_regime_code AS regime,b.competence,jsonb_agg(jsonb_build_object('id',d.id,'status',d.status,'gross',d.gross_amount_cents::text,'payload',d.normalized_payload)) AS docs
    FROM tax.fiscal_document_batches b JOIN core.establishments e ON e.tenant_id=b.tenant_id AND e.id=b.establishment_id
    JOIN tax.fiscal_documents d ON d.tenant_id=b.tenant_id AND d.batch_id=b.id
    WHERE b.tenant_id=$1 AND b.status='validated' AND d.normalized_payload->'items'->0->'metadata'->>'operation' IN ('COMPRA','SERVICO_TOMADO') GROUP BY b.id,e.tax_regime_code,b.competence`,[tenant]);
  assert.ok(lots.length);
  for(const lot of lots)for(const taxCode of lot.regime==='SIMPLES'?['DAS']:['IBS','CBS']){
    const {pack}=await engine.fiscalPack({rulePackCode:'TESTE26-'+lot.regime,competence:lot.competence,regimeCode:lot.regime,jurisdictionType:'FEDERAL',jurisdictionCode:'BR'});
    const items=batchItems(lot.docs,{taxCode,rbt12Cents:'35000000'},{pack,regime:lot.regime});
    const result=calculateFiscal({competence:lot.competence,regimeCode:lot.regime,jurisdiction:{type:'FEDERAL',code:'BR'},items},{...pack,rules:pack.rules.filter(r=>r.taxCode===taxCode)});
    assert.equal(result.totalTaxCents,'0');
    assert.equal(BigInt(result.totalCreditsCents)>0n,taxCode!=='DAS');
  }
  console.log(lots.length,'lotes de entrada validados com enquadramento');
  assert.deepEqual(await counts(),{...before,versions:before.versions+3});
}
try{
  await db.withTenantContext(user,tenant,async()=>{await update();if(!apply)throw rollback;});
  console.log('Versões gravadas no banco local.');
}catch(error){if(error!==rollback)throw error;console.log('Simulação concluída. Nada foi gravado. Use --apply para gravar.');}
finally{await db.onModuleDestroy();}
