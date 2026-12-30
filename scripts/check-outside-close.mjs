// Fiscal closing of a Simples company barred from collecting ICMS, ISS and IBS in the DAS, in a disposable copy.
// The copy moves one demonstration company to March 2027. Run with: node scripts/check-sieg-disposable.mjs --outside
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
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
const {signRequestContext}=await load('database/request-context-signature');
const {EnginesService}=await load('engines/engines.service');
const {PayrollPiiCryptoService}=await load('engines/payroll/pii-crypto.service');
const types=new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const db=new TenantDatabaseService(new pg.Pool({connectionString:local.href,types})),engine=new EnginesService(db,new PayrollPiiCryptoService());
const user=process.env.ORBE_AUTOMATION_USER_ID,tenant='00000000-0000-4000-8000-000000000001',rollback=new Error('rollback'),competence='2027-03';
const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
async function as(actor){
  const [{issued}]=await rows("SELECT current_setting('app.context_issued_at') AS issued");
  const ctx=signRequestContext(actor,tenant,issued,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",
    [ctx.userId,ctx.issuedAt,ctx.signature]);
}
async function undo(run){
  await db.query('SAVEPOINT scenario');
  await run();
  // Scenarios nest under the same name. Without the release, the outer one would only return to the inner one.
  await db.query('ROLLBACK TO SAVEPOINT scenario');
  await db.query('RELEASE SAVEPOINT scenario');
  await as(user);
}
const refused=(pattern,run)=>undo(()=>assert.rejects(run,error=>{assert.equal(error.status,409,error.message);assert.match(error.message,pattern);return true;}));

async function exercise(){
  const [{id:reviewer}]=await rows("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  const review=async run=>{await as(reviewer);try{return await run();}finally{await as(user);}};
  const [pack]=await rows("SELECT id FROM engine.rule_packs WHERE tenant_id=$1 AND code='TESTE26-SIMPLES'",[tenant]);
  for(const name of ['simples-jan-fev','simples-mar-dez']){
    const {id}=await engine.createRuleVersion(user,pack.id,JSON.parse(readFileSync(resolve(root,'docs/regras-2027',name+'.json'),'utf8')));
    await review(()=>engine.approveRuleVersion(reviewer,id));
    await engine.activateRuleVersion(user,id);
  }
  const batches=await rows(`SELECT b.id,b.establishment_id AS company,jsonb_agg(d.normalized_payload->'items') AS docs FROM tax.fiscal_document_batches b
    JOIN tax.fiscal_documents d ON d.tenant_id=b.tenant_id AND d.batch_id=b.id WHERE b.tenant_id=$1 AND b.competence=$2 GROUP BY 1,2`,[tenant,competence]);
  const items=b=>b.docs.flat(),sale=batches.find(b=>items(b).every(i=>i.metadata.operation==='REVENDA')),buy=batches.find(b=>b!==sale);
  assert.ok(batches.length===2&&sale&&buy);
  const period={establishmentId:sale.company,competence};
  const assess=async(batch,taxCode,sublimitStatus='EXCEEDED')=>(await engine.calculateFiscal(user,{...period,rulePackCode:'TESTE26-SIMPLES',regimeCode:'SIMPLES',
    jurisdiction:{type:'FEDERAL',code:'BR'},taxCode,useBatchItems:true,documentBatchId:batch.id,sublimitStatus,rbt12Cents:sublimitStatus==='EXCEEDED'?'400000000':'35000000'})).result;
  const approve=async()=>{
    for(const {id} of await rows("SELECT id FROM tax.assessments WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status='requires_review'",[tenant,sale.company,competence]))
      await review(()=>engine.approveTaxAssessment(reviewer,id));
  };
  const close=()=>engine.closeFiscalPeriod(user,period);
  const half=cents=>(BigInt(cents)*5n+5000n)/10000n,sum=list=>list.reduce((n,x)=>n+BigInt(x),0n).toString();

  // Still in the DAS: no ICMS or IBS apart. Purchases inside the state owe no DIFAL.
  await undo(async()=>{
    await assess(sale,'DAS','WITHIN');await assess(buy,'DAS','WITHIN');await assess(buy,'ISS','WITHIN');
    await approve();
    await refused(/sem apuração de DIFAL/,close);
    assert.equal((await assess(buy,'DIFAL','WITHIN')).totalTaxCents,'0');
    await approve();
    await refused(/sem apuração de (ANTECIPACAO|ICMS_ST).*sem apuração de (ANTECIPACAO|ICMS_ST)/,close);
    assert.equal((await assess(buy,'ANTECIPACAO','WITHIN')).totalTaxCents,'0');
    assert.equal((await assess(sale,'ICMS_ST','WITHIN')).totalTaxCents,'0');
    await approve();
    assert.equal((await close()).status,'closed');
  });
  // The DAS says one thing and ICMS another.
  await undo(async()=>{
    await assess(sale,'DAS','WITHIN');await assess(sale,'ICMS');await approve();
    await refused(/ICMS incompatível com a situação/,close);
  });

  const das=await assess(sale,'DAS');
  assert.ok(das.lines.every(l=>l.components.dasIBSCents===undefined&&l.components.dasICMSCents===undefined&&l.components.dasCBSCents!==undefined));
  await assess(buy,'DAS');await assess(buy,'ISS');
  assert.equal((await assess(sale,'ICMS')).totalTaxCents,sum(items(sale).map(i=>i.icmsCents)));
  await assess(buy,'ICMS');
  await assess(sale,'ICMS_ST');
  await approve();
  await refused(/sem apuração de IBS.*sem apuração de IBS/,close);
  assert.equal((await assess(sale,'IBS')).totalTaxCents,sum(items(sale).map(i=>2n*half(i.reformBaseCents))));
  const credit=await assess(buy,'IBS');
  assert.deepEqual([credit.totalTaxCents,credit.totalCreditsCents],['0',sum(items(buy).map(i=>(BigInt(i.reformBaseCents)*10n+5000n)/10000n))]);
  // Calculated but not approved yet still counts as missing.
  await refused(/sem apuração de IBS/,close);
  await approve();
  assert.equal((await close()).status,'closed');
  console.log('Empresa impedida OK: DAS só com tributos federais, ICMS, ISS e IBS à parte, e fechamento exige os quatro');
}
try{await db.withTenantContext(user,tenant,async()=>{await exercise();throw rollback;});}
catch(error){if(error!==rollback)throw error;console.log('Fechamento do Simples fora do DAS OK. Tudo desfeito.');}
finally{await db.onModuleDestroy();}
