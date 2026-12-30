// Fiscal closing of the whole demonstration portfolio, with a pack version that covers purchases, in a disposable copy.
// Run with: node scripts/check-sieg-disposable.mjs --close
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
const {signRequestContext}=await load('database/request-context-signature');
const {EnginesService}=await load('engines/engines.service');
const {PayrollPiiCryptoService}=await load('engines/payroll/pii-crypto.service');
const {pendingSources}=await load('engines/accounting/period-review');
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
async function refused(pattern,run){
  await db.query('SAVEPOINT refused');
  await assert.rejects(run,error=>{assert.equal(error.status,409,error.message);assert.match(error.message,pattern);return true;});
  await db.query('ROLLBACK TO SAVEPOINT refused');
}

async function exercise(){
  const [{id:reviewer}]=await rows("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  const review=async run=>{await as(reviewer);try{return await run();}finally{await as(user);}};
  const companies=await rows(`SELECT id,legal_name AS name,tax_regime_code AS regime FROM core.establishments WHERE tenant_id=$1 AND status='active' AND state='SP' ORDER BY id`,[tenant]);
  const jurisdiction={type:'FEDERAL',code:'BR'},code=c=>'TESTE26-'+c.regime,taxesOf=c=>c.regime==='SIMPLES'?['DAS']:['IBS','CBS'];
  const batches=(c,competence)=>rows('SELECT id FROM tax.fiscal_document_batches WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 ORDER BY id',[tenant,c.id,competence]);
  const assess=(c,competence,id,taxCode)=>engine.calculateFiscal(user,{establishmentId:c.id,competence,rulePackCode:code(c),regimeCode:c.regime,jurisdiction,taxCode,
    useBatchItems:true,documentBatchId:id,...(taxCode==='DAS'?{rbt12Cents:'35000000'}:{})});
  async function approveAll(c,competence){
    for(const {id} of await rows("SELECT id FROM tax.assessments WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status='requires_review'",[tenant,c.id,competence]))
      await review(()=>engine.approveTaxAssessment(reviewer,id));
  }

  // The new version starts after the current one. September and earlier keep version 1.
  for(const regime of new Set(companies.map(c=>c.regime))){
    const [pack]=await rows(`SELECT p.id,max(v.version_number)::int AS version FROM engine.rule_packs p JOIN engine.rule_versions v ON v.tenant_id=p.tenant_id AND v.rule_pack_id=p.id
      WHERE p.tenant_id=$1 AND p.code=$2 GROUP BY p.id`,[tenant,'TESTE26-'+regime]);
    if(pack.version>1)continue;
    const version=await engine.createRuleVersion(user,pack.id,{versionNumber:2,validFrom:'2026-10-01',validTo:'2026-12-31',
      rules:{schemaVersion:1,currency:'BRL',rules:fiscalRules(regime)},sourceReferences:[{title:'Simulação',url:'https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm',checkedAt:'2026-12-29'}]});
    await review(()=>engine.approveRuleVersion(reviewer,version.id));
    await engine.activateRuleVersion(user,version.id);
  }

  const month='2026-11';
  // The copy brings what the team already assessed. Start the month again, only here, inside the rolled back transaction.
  await db.query("UPDATE tax.assessments SET status='cancelled' WHERE tenant_id=$1 AND competence=$2 AND status='requires_review'",[tenant,month]);
  let credits=0n,exempt=0;
  // A validated note can be reopened to fix its data, with a reason, until the month has an assessment.
  const [note]=await rows(`SELECT id,normalized_payload AS payload,gross_amount_cents::text AS gross FROM tax.fiscal_documents
    WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status='validated' ORDER BY id LIMIT 1`,[tenant,companies[0].id,month]);
  const old=note.payload.items[0].description??note.payload.items[0].metadata.description,fix=[{index:1,field:'description',before:old,after:'Descrição conferida'}];
  const decide=(decision,message,corrections)=>review(()=>engine.reviewFiscalDocument(reviewer,note.id,decision,message,corrections));
  await refused(/Informe a justificativa/,()=>decide('validated','',fix));
  await refused(/Altere algum dado/,()=>decide('validated','Conferência'));
  await refused(/total dos itens/,()=>decide('validated','Conferência',[{index:1,field:'grossCents',before:note.payload.items[0].grossCents,after:'1'}]));
  await decide('validated','Conferido no DANFE',fix);
  await decide('rejected','Nota de outra empresa');
  await decide('validated','Rejeição desfeita');
  const [saved]=await rows('SELECT normalized_payload AS payload,gross_amount_cents::text AS gross,status FROM tax.fiscal_documents WHERE tenant_id=$1 AND id=$2',[tenant,note.id]);
  assert.deepEqual([saved.payload.items[0].description??saved.payload.items[0].metadata.description,saved.gross,saved.status],['Descrição conferida',note.gross,'validated']);
  assert.equal(Number((await rows("SELECT count(*) AS n FROM audit.events WHERE tenant_id=$1 AND action_code='fiscal.document.reopened' AND entity_id::text=$2",[tenant,note.id]))[0].n),3);
  console.log('Nota validada reaberta e editada com justificativa');
  for(const c of companies){
    const period={establishmentId:c.id,competence:month};
    await refused(/sem apuração aprovada/,()=>engine.closeFiscalPeriod(user,period));
    for(const {id} of await batches(c,month))for(const tax of taxesOf(c)){
      const {result}=await assess(c,month,id,tax);
      credits+=BigInt(result.totalCreditsCents);
      exempt+=result.lines.filter(l=>l.method==='NO_INCIDENCE').length;
    }
    if(c===companies[0])await refused(/Devolva as apurações/,()=>decide('validated','Outra correção',[{...fix[0],before:'Descrição conferida',after:'X'}]));
    await approveAll(c,month);
    assert.equal((await engine.closeFiscalPeriod(user,period)).status,'closed',c.name);
    // November has active employees and no payroll at all.
    assert.deepEqual(await pendingSources(db,period),{fiscal:false,payroll:true},c.name);
    await refused(/a folha de Pessoal/,()=>engine.closeAccountingPeriod(user,period));
  }
  assert.ok(credits>0n&&exempt>0);
  console.log('Novembro OK:',companies.length,'empresas com Fiscal fechado e folha ausente apontada no Contábil');

  const presumed=companies.find(c=>c.regime==='PRESUMIDO'),real=companies.find(c=>c.regime==='REAL'),december='2026-12',period={establishmentId:presumed.id,competence:december};
  await review(async()=>{
    for(const {id} of await rows("SELECT id FROM tax.fiscal_documents WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3 AND status='received'",[tenant,presumed.id,december]))
      await engine.reviewFiscalDocument(reviewer,id,'validated','Conferência de dados sintéticos.');
  });
  for(const {id} of await batches(presumed,december))for(const tax of taxesOf(presumed))await assess(presumed,december,id,tax);
  await approveAll(presumed,december);
  await refused(/Trimestre sem apuração consolidada aprovada de IRPJ/,()=>engine.closeFiscalPeriod(user,period));
  const revenue=await rows(`SELECT i->'metadata'->>'operation' AS operation,sum((i->>'grossCents')::bigint)::text AS cents FROM tax.fiscal_documents d,jsonb_array_elements(d.normalized_payload->'items') i
    WHERE d.tenant_id=$1 AND d.establishment_id=$2 AND i->'metadata'->>'operation' IN ('REVENDA','INDUSTRIALIZACAO','SERVICO_PRESTADO') GROUP BY 1`,[tenant,presumed.id]);
  const quarter=await engine.calculateFiscal(user,{...period,rulePackCode:code(presumed),regimeCode:presumed.regime,jurisdiction,
    items:revenue.map(r=>({lineId:'TRIMESTRE-'+r.operation,ruleCode:'BASE_'+r.operation,amountCents:r.cents,metadata:{operation:r.operation}}))});
  assert.equal(quarter.result.taxCode,'IRPJ');
  await approveAll(presumed,december);
  assert.equal((await engine.closeFiscalPeriod(user,period)).status,'closed');
  console.log('Presumido OK: trimestre exige o IRPJ consolidado e fecha depois da aprovação');

  const profit=await engine.calculateFiscal(user,{establishmentId:real.id,competence:december,rulePackCode:code(real),regimeCode:real.regime,jurisdiction,
    items:[{lineId:'RESULTADO-4T',ruleCode:'RESULTADO',amountCents:'10000000',accountingLossCents:'0',additionsCents:'0',exclusionsCents:'0',lossCarryforwardCents:'0'}]});
  assert.equal(profit.result.netTaxCents,'1900000');
  console.log('Lucro Real OK: R$ 100.000,00 geram R$ 19.000,00 com o adicional da simulação');
}
try{await db.withTenantContext(user,tenant,async()=>{await exercise();throw rollback;});}
catch(error){if(error!==rollback)throw error;console.log('Fechamento da carteira OK. Tudo desfeito.');}
finally{await db.onModuleDestroy();}
