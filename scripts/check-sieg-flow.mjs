import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const root = resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
assert.equal(process.env.ORBE_DISPOSABLE_DATABASE,'yes');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(process.env.DATABASE_URL);
process.loadEnvFile(resolve(root,'.env'));
const local = new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1'].includes(local.hostname) && local.pathname === '/orbe' && process.env.NODE_ENV !== 'production',
  'Only the local orbe development database is supported.');
assert.ok(local.port&&local.port!=='5432'&&local.hostname==='127.0.0.1');
process.env.ORBE_ANTIVIRUS_MODE='clamav';
process.env.ORBE_CLAMAV_HOST='127.0.0.1';
process.env.ORBE_CLAMAV_PORT='3310';
const require = createRequire(new URL('../apps/api/package.json',import.meta.url));
const pg = require('pg');
const { TenantDatabaseService } = await import('../apps/api/dist/database/tenant-database.service.js');
const { signRequestContext } = await import('../apps/api/dist/database/request-context-signature.js');
const { EnginesService } = await import('../apps/api/dist/engines/engines.service.js');
const { PayrollPiiCryptoService } = await import('../apps/api/dist/engines/payroll/pii-crypto.service.js');

const types = new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const pool = new pg.Pool({connectionString:local.href,types});
const db = new TenantDatabaseService(pool);
const engine = new EnginesService(db,new PayrollPiiCryptoService());
const { DepartmentDashboardController } = await import('../apps/api/dist/engines/department-dashboard.controller.js');
const dashboard=new DepartmentDashboardController(db,engine);
const user = process.env.ORBE_AUTOMATION_USER_ID;
const tenant = '00000000-0000-4000-8000-000000000001';


const { BpoFinanceService } = await import('../apps/api/dist/expansion/bpo-finance.service.js');
const operations = new BpoFinanceService(db);
const rollback = new Error('Test completed, roll back all fixtures.');
const one = async (sql, args=[]) => {
  const { rows } = await db.query(sql,args);
  assert.equal(rows.length,1,sql);
  return rows[0];
};

// Change the signed identity within this one transaction for independent review.
async function as(actor) {
  // Both roles belong to this transaction. Preserve the original request timestamp.
  const issuedAt=(await one("SELECT current_setting('app.context_issued_at') AS issued")).issued;
  const ctx=signRequestContext(actor,tenant,issuedAt,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",
    [ctx.userId,ctx.issuedAt,ctx.signature]);
  assert.equal((await one('SELECT core.current_user_id() AS id')).id,actor);
}

import {chromium} from 'playwright';
import {createHash} from 'node:crypto';
const {zipSync}=require('fflate');
const {SiegClient}=await import('../apps/api/dist/production/sieg.js');
const {ProductionService}=await import('../apps/api/dist/production/production.service.js');
const {ClamAvScannerService}=await import('../apps/api/dist/production/antivirus/clamav-scanner.service.js');
const {batchItems}=await import('../apps/api/dist/engines/fiscal/batch-items.js');
const {calculateFiscal}=await import('../apps/api/dist/engines/fiscal/fiscal.engine.js');
const {transitionIssue}=await import('../apps/api/dist/engines/fiscal/verification.js');
const memory=new Map(),ids=[];
const ged=new ProductionService(db,{driver:'local',async put(t,ext,bytes){
  const id=randomUUID();memory.set(id,bytes);return id;
},async delete(id){memory.delete(id);},async get(id){return memory.get(id);}},new ClamAvScannerService());
const products=[['Canetas esferográficas','96081000',200],['Borrachas de apagar','40169200',300]];
const sourceUrl='https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico';
function xml(cnpj,n,factor,competence){
  const items=products.map(([name,,price],i)=>{
    const base=factor*price;
    return '<det nItem="'+(i+1)+'"><prod><cProd>SKU'+i+'</cProd><xProd>'+name+'</xProd><NCM>00000000</NCM><CFOP>5102</CFOP>'+
      '<uCom>UN</uCom><qCom>'+factor+'.000</qCom><vProd>'+base+'.00</vProd></prod><imposto><ICMS><ICMSSN102><CSOSN>102</CSOSN></ICMSSN102></ICMS>'+
      '<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>'+base+'.00</vBC><vIBS>'+(base/1000).toFixed(2)+
      '</vIBS><gCBS><vCBS>'+(base*9/1000).toFixed(2)+'</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>';
  }).join('');
  return Buffer.from('<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe'+(competence.replace('-','')+String(factor*100+n)).padStart(44,'3')+
    '"><ide><mod>55</mod><serie>1</serie><nNF>'+n+'</nNF><natOp>REVENDA</natOp><dhEmi>'+competence+'-09T12:00:00-03:00</dhEmi></ide>'+
    '<emit><CNPJ>'+cnpj+'</CNPJ></emit><dest><CNPJ>11111111000111</CNPJ></dest>'+items+
    '<total><ICMSTot><vNF>'+factor*500+'.00</vNF></ICMSTot></total></infNFe></NFe><protNFe><infProt><cStat>100</cStat></infProt></protNFe></nfeProc>');
}
const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
const page=await browser.newPage();
const ts=createRequire(new URL('../apps/web/package.json',import.meta.url))('typescript');
async function load(name,file){
  const src=readFileSync(resolve(root,'apps/web/lib/'+file+'.ts'),'utf8');
  const {outputText}=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  await page.addScriptTag({content:'window.'+name+'={};((exports,require)=>{'+outputText+'\n})(window.'+name+',()=>window.forms);'});
}
async function checkBulkInsert({establishmentId,competence}) {
  await db.query('SAVEPOINT qa_bulk');
  const sources=(await db.query(`INSERT INTO docs.documents
    (tenant_id,storage_key,file_name,media_type,byte_size,sha256,uploaded_by,scan_status)
    SELECT $1, 'qa/'||k, 'qa.xml','application/xml',10,encode(sha256(convert_to(k,'UTF8')),'hex'),$2,'clean'
    FROM (SELECT gen_random_uuid()::text AS k FROM generate_series(1,5000)) x RETURNING id,sha256`,[tenant,user])).rows;
  const first=sources[0].id;
  const entry={establishmentId,categoryCode:'QA',description:'QA',amountCents:'100',
    dueDate:'2020-01-01',sourceDocumentId:first};
  const payable=await operations.createPayable(user,{...entry,payeeName:'QA'});
  const receivable=await operations.createReceivable(user,{...entry,payerName:'QA'});
  await assert.rejects(operations.approvePayable(user,payable.id),{status:409});
  await db.query("UPDATE expansion.bpo_payables SET status='approved' WHERE tenant_id=$1 AND id=$2",[tenant,payable.id]);
  await operations.dashboard(establishmentId);
  const filters={establishmentId,status:'overdue',limit:200};
  assert.ok((await operations.listPayables(filters)).some(row=>row.id===payable.id));
  assert.ok((await operations.listReceivables(filters)).some(row=>row.id===receivable.id));
  await operations.listPaymentBatches(100,establishmentId);
  await operations.listBankTransactions({establishmentId});
  const statuses=await one(`SELECT p.status AS payable, r.status AS receivable FROM expansion.bpo_payables p
    JOIN expansion.bpo_receivables r ON p.tenant_id=r.tenant_id WHERE p.tenant_id=$1 AND p.id=$2 AND r.id=$3`,
    [tenant,payable.id,receivable.id]);
  assert.deepEqual(statuses,{payable:'approved',receivable:'open'});
  console.log('BPO · vencimentos calculados sem alterar registros e autoaprovação bloqueada');
  await db.query("UPDATE docs.documents SET scan_status='pending' WHERE tenant_id=$1 AND id=$2",[tenant,first]);
  await assert.rejects(operations.createReceivable(user,{...entry,payerName:'QA'}),{status:404});
  await db.query("UPDATE docs.documents SET scan_status='clean' WHERE tenant_id=$1 AND id=$2",[tenant,first]);
  const documents=sources.map(({id,sha256},i)=>({sourceDocumentId:id,contentHash:sha256,documentType:'NFE',
    documentKey:'qa-'+id,issuedAt:competence+'-01',competence,grossAmountCents:'9007199254740993',
    documentNumber:String(i),series:'001',normalizedPayload:{index:i,description:"Café d'água"}}));
  const input={establishmentId,competence,documents};
  await db.query('SAVEPOINT qa_success');
  const start=performance.now();
  const batch=await engine.createFiscalDocumentBatch(user,input);
  const elapsed=performance.now()-start;
  const saved=await one(`SELECT count(*)::int AS n, bool_and(gross_amount_cents=9007199254740993
    AND tax_amount_cents=0 AND series='001' AND normalized_payload->>'index'=document_number
    AND normalized_payload->>'description'=$3) AS ok FROM tax.fiscal_documents WHERE tenant_id=$1 AND batch_id=$2`,
    [tenant,batch.id,"Café d'água"]);
  assert.deepEqual(saved,{n:5000,ok:true});
  console.log('Gravação de 5000 documentos conferida em',Math.round(elapsed),'ms');
  await db.query('ROLLBACK TO SAVEPOINT qa_success');
  await db.query('RELEASE SAVEPOINT qa_success');
  // The last row conflicts with a previously stored document. Roll back the entire failed import.
  await engine.createFiscalDocumentBatch(user,{...input,documents:documents.slice(-1)});
  await db.query('SAVEPOINT qa_failure');
  await assert.rejects(engine.createFiscalDocumentBatch(user,input),{code:'23505'});
  await db.query('ROLLBACK TO SAVEPOINT qa_failure');
  const count=async()=>one('SELECT count(*)::int AS n FROM tax.fiscal_documents WHERE tenant_id=$1 AND source_document_id=ANY($2::uuid[])',[tenant,sources.map(x=>x.id)]);
  assert.equal((await count()).n,1);
  await db.query('ROLLBACK TO SAVEPOINT qa_bulk');
  await db.query('RELEASE SAVEPOINT qa_bulk');
  assert.equal((await count()).n,0);
  console.log('GED pendente bloqueado e lote de 5000 com conflito final revertido');
}

async function exercise(){
  const {id:reviewer}=await one("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  assert.notEqual(user,reviewer);
  async function review(fn){await as(reviewer);try{return await fn();}finally{await as(user);}}
  const companies=(await db.query("SELECT e.id,e.cnpj,d.preferences FROM core.establishments e JOIN engine.calculation_defaults d ON d.establishment_id=e.id AND d.tenant_id=e.tenant_id WHERE e.tenant_id=$1 AND e.status='active' AND e.legal_name IN ('Controle A · Teste ORBE','Controle B · Teste ORBE') ORDER BY e.legal_name",[tenant])).rows;
  assert.equal(companies.length,2);
  for(const [i,{id,preferences}] of companies.entries()){
    assert.equal(preferences.regimeCode,'SIMPLES');
    const draft=await engine.draftCatalog(user,{establishmentId:id,competence:i?'2026-08':'2026-07',
      pack:preferences.fiscalPack,baseVersion:i+1,products:products.map(([description,ncm])=>({
        description,rule:'COMERCIO',sourceUrl,legalBasis:'Resolução Gecex 272/2021 · NCM '+ncm,match:{ncm}
      }))});
    await review(()=>engine.approveRuleVersion(reviewer,draft.id));
    await engine.activateRuleVersion(user,draft.id);
  }
  for(const [i,competence] of [[0,'2026-09'],[1,'2026-09'],[1,'2027-01']]){
    const {id:establishmentId,cnpj,preferences}=companies[i];
    const transition=competence==='2026-09';
    if(!transition){
      // Synthetic January fixture only. No change to approved or closed periods.
      const v=await one('SELECT v.* FROM engine.rule_versions v JOIN engine.rule_packs p ON p.id=v.rule_pack_id WHERE p.tenant_id=$1 AND p.code=$2 AND v.version_number=3',[tenant,preferences.fiscalPack]);
      const draft=await engine.createRuleVersion(user,v.rule_pack_id,{versionNumber:4,validFrom:'2027-01-01',validTo:'2027-01-31',
        rules:v.rules_json,sourceReferences:v.source_references});
      await review(()=>engine.approveRuleVersion(reviewer,draft.id));
      await engine.activateRuleVersion(user,draft.id);
    }
    const period={establishmentId,competence},factor=i+1,company=i?'B':'A';
    const first=xml(cnpj,1,factor,competence);
    const zip=zipSync({'1.xml':first,'2.xml':xml(cnpj,2,factor,competence),'dup.xml':first,
      'foreign.xml':xml(companies[1-i].cnpj,3,factor,competence),'broken.xml':Buffer.from('<nota>')});
    const client=new SiegClient(async url=>url.endsWith('/create-jwt')?Response.json({token:'simulado'}):
      Response.json({Status:'Sucesso',Mensagens:[Buffer.from(zip).toString('base64')]}));
    const result=await client.download('teste',{...period,cnpj,model:'NFE',direction:'SAIDA',skip:0});
    assert.deepEqual([result.files.length,result.rejected,result.duplicates],[2,2,1]);
    const sources=[];
    for(const {name,base64} of result.files){
      const doc=await ged.uploadDocument(user,{fileName:name,mediaType:'application/xml',departmentCode:'FISCAL',base64});
      const bytes=Buffer.from(base64,'base64');
      assert.equal(doc.sha256,createHash('sha256').update(bytes).digest('hex'));
      ids.push(doc.id);
      sources.push({xml:bytes.toString(),sourceDocumentId:doc.id,contentHash:doc.sha256});
    }
    const guide=(await dashboard.fiscal(period)).guidance;
    assert.equal(guide.rules.filter(r=>r.sourceUrl===sourceUrl).length,2);
    const {body,patches}=await page.evaluate(({sources,guide,period,cnpj})=>{
      if(window.guide.guideItem('Produto sem correspondência',{operation:'REVENDA'},false,guide).length)
        throw Error('Sugestão sem correspondência');
      const patches={};
      const documents=sources.map(({xml,...source})=>{
        const draft=window.parser.xmlDraft(xml,period.competence,cnpj);
        patches[draft.documentKey]=draft.normalizedPayload.items.map(({description,metadata},index)=>{
          const suggestion=window.guide.guideItem(description,metadata,false,guide);
          if(suggestion.length!==1)throw Error('Classificação ausente ou ambígua');
          const {rule,changes}=suggestion[0];
          const label=window.ai.suggestOperation(metadata.operation+' '+description).label;
          return {index:index+1,field:'ncm',before:metadata.ncm,after:changes.ncm,law:rule.legalBasis,url:rule.sourceUrl,label};
        });
        return {...draft,...source};
      });
      const {body}=window.forms.departmentRequest('fiscalBatch','','',{...period,sourceCode:'INTEGRATION',documents});
      return {body,patches};
    },{sources,guide,period,cnpj});
    if(i===0) await checkBulkInsert(body);
    const batch=await engine.createFiscalDocumentBatch(user,body);
    const history={...period,rbt12Cents:i?'12000000':'30000000'},das=i?'8000':'5320';
    const calculate=()=>engine.calculateFiscal(user,{...history,rulePackCode:preferences.fiscalPack,taxCode:'DAS',regimeCode:'SIMPLES',
      jurisdiction:{type:'FEDERAL',code:'BR'},useBatchItems:true,documentBatchId:batch.id});
    await assert.rejects(calculate(),{status:409});
    const received=await engine.listFiscalDocuments({batchId:batch.id});
    assert.equal(received.length,2);
    for(const doc of received){
      const corrections=patches[doc.documentKey].map(({law,url,label,...patch},k)=>{
        assert.equal(label,'Mercadoria');assert.equal(url,sourceUrl);assert.ok(law.includes(products[k][1]));
        assert.equal(patch.before,'00000000');assert.equal(patch.after,products[k][1]);return patch;
      });
      assert.equal(corrections.length,2);
      await review(()=>engine.reviewFiscalDocument(reviewer,doc.id,'validated','Conferência simulada · Resolução Gecex 272/2021',corrections));
    }
    const docs=(await db.query('SELECT id,status,gross_amount_cents::text AS gross,normalized_payload AS payload FROM tax.fiscal_documents WHERE batch_id=$1',[batch.id])).rows;
    for(const doc of docs)assert.deepEqual(doc.payload.items.map(x=>x.metadata.ncm),products.map(p=>p[1]));
    const preview=await dashboard.fiscal(history);
    assert.equal(preview.fiscal.taxes.find(t=>t.code==='DAS')?.tax,das,JSON.stringify(preview.fiscal.notices));
    const calc=await calculate();
    await assert.rejects(calculate(),{status:409});
    assert.equal(calc.result.netTaxCents,das);assert.equal(calc.result.lines.length,4);
    const assessment=await one('SELECT id FROM tax.assessments WHERE tenant_id=$1 AND execution_id=$2',[tenant,calc.executionId]);
    await review(()=>engine.approveTaxAssessment(reviewer,assessment.id));
    if(transition)for(const taxCode of ['IBS','CBS']){
      assert.match(transitionIssue(competence,'SIMPLES',taxCode),/348/);
      const items=batchItems(docs,{taxCode});
      const rates=taxCode==='IBS'?{stateRateBps:10,municipalRateBps:0}:{rateBps:90};
      const regular=calculateFiscal({competence,regimeCode:'REAL',jurisdiction:{type:'FEDERAL',code:'BR'},items},
        {schemaVersion:1,currency:'BRL',rules:[{code:'QA',method:taxCode,taxCode,match:{taxClass:'000001',reformCst:'000'},...rates}]});
      assert.equal(regular.lines.length,4);
      const declared=docs.flatMap(d=>d.payload.items.map(item=>item[taxCode==='IBS'?'ibsCents':'cbsCents']));
      assert.deepEqual(regular.lines.map(line=>line.taxCents).sort(),declared.sort());
      assert.equal(regular.totalTaxCents,String(factor*(taxCode==='IBS'?100:900)));
    }
    if(transition)assert.match(transitionIssue(competence,'SIMPLES','IS'),/2027/);
    const post=()=>engine.createFiscalJournalDraft(user,assessment.id,{entryDate:competence+'-30',debitAccountCode:'T26.3.02',creditAccountCode:'T26.2.01'});
    if(i&&transition){
      await assert.rejects(post(),/demonstração já fechada em 2026-11/);
      console.log(company,competence,'DAS',das,'IBS 200 CBS 1800 no cenário regular, fechamento protegido');
      continue;
    }
    const journal=(await post()).journalEntry;
    await review(()=>engine.approveJournal(reviewer,journal.id));
    await engine.postJournal(user,journal.id);
    await assert.rejects(post(),{status:409});
    const entry=await one('SELECT sum(debit_cents)::text AS dr,sum(credit_cents)::text AS cr FROM accounting.journal_lines WHERE journal_entry_id=$1',[journal.id]);
    assert.deepEqual(entry,{dr:das,cr:das});
    console.log(company,competence,{documents:docs.length,items:4,sales:factor*100000,das,entry,regularSimulation:transition?{ibs:factor*100,cbs:factor*900}:null});
  }
  assert.equal(memory.size,6);
  throw rollback;
}
try{
  assert.match(process.env.ORBE_SIEG_QA_ID??'',/^orbe-qa-[a-f0-9]{12}$/);
  const marker=await pool.query("SELECT shobj_description(oid,'pg_database') AS tag FROM pg_database WHERE datname=current_database()");
  assert.equal(marker.rows[0].tag,process.env.ORBE_SIEG_QA_ID,'Banco sem identificação de teste');
  for(const [name,file] of Object.entries({forms:'department-actions',parser:'xml-draft',guide:'fiscal-guidance',ai:'item-analysis'}))await load(name,file);
  await db.withTenantContext(user,tenant,exercise);
}catch(error){
  if(error!==rollback)throw error;
  await db.withTenantContext(user,tenant,async()=>assert.equal((await one('SELECT count(*)::int AS n FROM docs.documents WHERE id=ANY($1::uuid[])',[ids])).n,0));
  console.log('Rollback confirmado · GED em memória, ClamAV local e SIEG simulado');
}finally{await browser.close();await pool.end();}
