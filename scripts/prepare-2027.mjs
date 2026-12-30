// Drafts of the 2027 packs, from docs/regras-2027. Local development only.
// Without --apply: approves and activates in a transaction that is always rolled back, to prove the rules.
// With --apply: records the drafts and nothing else. Approval and activation stay with the team.
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';

const root=resolve(import.meta.dirname,'..'),apply=process.argv.includes('--apply'),folder=resolve(root,'docs/regras-2027');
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
const {calculateFiscal}=await load('engines/fiscal/fiscal.engine');
const {batchItems}=await load('engines/fiscal/batch-items');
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
const drafts=readdirSync(folder).filter(f=>f.endsWith('.json')).map(f=>({file:f,...JSON.parse(readFileSync(resolve(folder,f),'utf8'))}))
  .sort((a,b)=>a.packCode.localeCompare(b.packCode)||a.versionNumber-b.versionNumber);

async function record(){
  assert.equal(drafts.length,8);
  for(const d of drafts){
    const [pack]=await rows(`SELECT p.id,max(v.version_number)::int AS last FROM engine.rule_packs p JOIN engine.rule_versions v ON v.tenant_id=p.tenant_id AND v.rule_pack_id=p.id
      WHERE p.tenant_id=$1 AND p.code=$2 GROUP BY p.id`,[tenant,d.packCode]);
    assert.equal(pack?.last,d.versionNumber-1,d.packCode+' não está na versão esperada. Nada foi alterado.');
    d.id=(await engine.createRuleVersion(user,pack.id,d)).id;
  }
}
async function prove(){
  const [{id:reviewer}]=await rows("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  for(const d of drafts){
    await db.query('SAVEPOINT version');
    await as(reviewer);
    if(d.packCode.includes('FOLHA')){
      // The social security table of 2027 is missing, so nobody can approve it by mistake.
      await assert.rejects(()=>engine.approveRuleVersion(reviewer,d.id),e=>{console.log(d.file,'aprovação recusada:',e.message);return e.status===409;});
      await db.query('ROLLBACK TO SAVEPOINT version');
      continue;
    }
    await engine.approveRuleVersion(reviewer,d.id);
    await as(user);
    await engine.activateRuleVersion(user,d.id);
  }
  const run=async(regime,competence,taxCode,operation,amountCents,extra={})=>{
    const {pack}=await engine.fiscalPack({rulePackCode:'TESTE26-'+regime,competence,regimeCode:regime,jurisdictionType:'FEDERAL',jurisdictionCode:'BR'});
    return calculateFiscal({competence,regimeCode:regime,jurisdiction:{type:'FEDERAL',code:'BR'},items:[{lineId:'1',ruleCode:'',amountCents,...extra,
      metadata:{operation,taxClass:'000001',reformCst:'000',...extra.metadata}}]},{...pack,rules:pack.rules.filter(r=>r.taxCode===taxCode)});
  };
  // ICMS and ISS come from the invoice, through the same reader used for the lots.
  const invoice=async(regime,competence,taxCode,operation,values,metadata={},inputs={})=>{
    const {pack}=await engine.fiscalPack({rulePackCode:'TESTE26-'+regime,competence,regimeCode:regime,jurisdictionType:'FEDERAL',jurisdictionCode:'BR'});
    const items=batchItems([{id:'nota',gross:'100000',status:'validated',payload:{xmlOrigin:true,items:[{grossCents:'100000',direction:['COMPRA','SERVICO_TOMADO'].includes(operation)?'ENTRADA':'SAIDA',
      ...values,metadata:{operation,origin:'SP',destination:'SP',...metadata}}]}}],{taxCode,...inputs},{pack,regime});
    if(!items.length)return null;
    const r=calculateFiscal({competence,regimeCode:regime,jurisdiction:{type:'FEDERAL',code:'BR'},items},{...pack,rules:pack.rules.filter(x=>x.taxCode===taxCode)});
    return [r.totalTaxCents,r.totalCreditsCents];
  };
  const tax=async(...args)=>(await run(...args)).totalTaxCents,credit=async(...args)=>(await run(...args)).totalCreditsCents;
  // R$ 1.000,00 in each case.
  for(const [regime,pis,cofins] of [['PRESUMIDO','650','3000'],['REAL','1650','7600']]){
    assert.deepEqual([await tax(regime,'2027-02','PIS','REVENDA','100000'),await tax(regime,'2027-02','COFINS','REVENDA','100000')],[pis,cofins]);
    assert.deepEqual([await tax(regime,'2027-03','CBS','REVENDA','100000'),await tax(regime,'2027-12','IBS','REVENDA','100000')],['10400','100']);
    // Credit depends on how the supplier pays: full, the amount in the invoice, or none.
    const from=supplierRegime=>({metadata:{supplierRegime}});
    assert.equal(await credit(regime,'2027-03','CBS','COMPRA','100000',from('NORMAL')),'10400');
    assert.equal(await credit(regime,'2027-03','CBS','COMPRA','100000',{...from('SIMPLES'),documentTaxCents:'1746'}),'1746');
    assert.equal(await credit(regime,'2027-03','IBS','SERVICO_TOMADO','100000',from('MEI')),'0');
    await assert.rejects(()=>run(regime,'2027-03','CBS','COMPRA','100000',from('SIMPLES')),/Informe o valor/);
    await assert.rejects(()=>run(regime,'2027-03','CBS','COMPRA','100000'));
    // Taxes that ended or have not started have no rule in the period.
    await assert.rejects(()=>run(regime,'2027-03','PIS','REVENDA','100000'));
    await assert.rejects(()=>run(regime,'2027-02','CBS','REVENDA','100000'));
    // December 2026 keeps the test rates.
    assert.equal(await tax(regime,'2026-12','CBS','REVENDA','100000'),'900');
  }
  for(const regime of ['PRESUMIDO','REAL'])for(const month of ['2027-02','2027-03']){
    const goods=(bps,meta={},more={})=>invoice(regime,month,'ICMS','REVENDA',{icmsBaseCents:'100000',icmsCents:String(bps*10),...more},{cst:'00',...meta});
    assert.deepEqual([await goods(1800),await goods(700,{destination:'BA'}),await goods(1200,{destination:'PR'})],[['18000','0'],['7000','0'],['12000','0']]);
    await assert.rejects(()=>goods(1800,{destination:'BA'}),/alíquota de ICMS/);
    await assert.rejects(()=>goods(1700,{origin:'PR'}),/De PR para SP, o pacote aceita 4%, 12%/);
    // Companies of other states: general rate, interstate rate and the rate of the product informed in the review.
    assert.deepEqual([await goods(1950,{origin:'PR',destination:'PR'}),await goods(700,{origin:'PR',destination:'BA'}),await goods(1200,{origin:'BA'}),
      await goods(1200,{origin:'PR',destination:'PR',internalRateBps:'1200'})],[['19500','0'],['7000','0'],['12000','0'],['12000','0']]);
    if(month==='2027-02')await assert.rejects(()=>goods(1900,{origin:'MS',destination:'MS'}));else assert.deepEqual(await goods(1900,{origin:'MS',destination:'MS'}),['19000','0']);
    const ipi=(operation,values,meta)=>invoice(regime,month,'IPI',operation,values,meta),taxed={ipiCents:'5000',ipiBaseCents:'100000'};
    assert.deepEqual([await ipi('INDUSTRIALIZACAO',taxed),await ipi('COMPRA',taxed,{cfop:'5101',ipiCredit:'YES'}),await ipi('COMPRA',taxed,{cfop:'1102'}),await ipi('REVENDA',{})],
      [['5000','0'],['0','5000'],['0','0'],['0','0']]);
    if(month==='2027-02')await assert.rejects(()=>ipi('INDUSTRIALIZACAO',{}),/valor de IPI/);else assert.deepEqual(await ipi('INDUSTRIALIZACAO',{}),['0','0']);
    assert.deepEqual(await invoice(regime,month,'ICMS','COMPRA',{icmsBaseCents:'100000',icmsCents:'12000'},{cst:'00',origin:'MG'}),['0','12000']);
    assert.deepEqual(await invoice(regime,month,'ICMS','COMPRA',{},{cst:'60'}),['0','0']);
    assert.deepEqual(await invoice(regime,month,'ICMS','COMPRA',{icmsSimplesCents:'1360'},{csosn:'101'}),['0','1360']);
    // The customer withheld the ISS of a service: nothing is left to pay. The company pays what it withheld.
    const service={issBaseCents:'100000',issCents:'2900'};
    assert.deepEqual([await invoice(regime,month,'ISS','SERVICO_PRESTADO',service),await invoice(regime,month,'ISS','SERVICO_PRESTADO',{...service,issWithheldCents:'2900'}),
      await invoice(regime,month,'ISS','SERVICO_TOMADO',{...service,issWithheldCents:'2900'})],[['2900','0'],['0','0'],['2900','0']]);
    assert.equal(await invoice(regime,month,'ICMS','SERVICO_PRESTADO',service),null);
    assert.equal(await invoice(regime,month,'ISS','REVENDA',{},{cst:'00',taxClass:'000001',reformCst:'000'}),null);
  }
  assert.deepEqual([await invoice('SIMPLES','2027-03','ISS','SERVICO_TOMADO',{issBaseCents:'100000',issCents:'5000',issWithheldCents:'5000'}),await invoice('SIMPLES','2027-03','ISS','COMPRA',{}),
    await invoice('SIMPLES','2027-03','ISS','REVENDA',{})],[['5000','0'],['0','0'],null]);
  // Simples, R$ 1.000,00 and R$ 350,000 in 12 months: 8.5257% of services with 32% of ISS, 5.6029% of goods with 34% of ICMS.
  for(const month of ['2027-02','2027-03']){
    const sn=(taxCode,operation,values={},meta={},status)=>invoice('SIMPLES',month,taxCode,operation,values,meta,{rbt12Cents:'35000000',...(status?{sublimitStatus:status}:{})});
    const withheld={issBaseCents:'100000',issCents:'2728',issWithheldCents:'2728'};
    assert.deepEqual([await sn('DAS','SERVICO_PRESTADO'),await sn('DAS','SERVICO_PRESTADO',withheld)],[['8526','0'],['5797','0']]);
    assert.deepEqual([await sn('DAS','REVENDA',{},{csosn:'102'}),await sn('DAS','REVENDA',{},{csosn:'500'})],[['5603','0'],['3698','0']]);
    const buy=(meta,values={})=>sn('DIFAL','COMPRA',values,{origin:'MG',csosn:'102',...meta});
    assert.deepEqual([await buy({}),await buy({goodsOrigin:'2'}),await buy({internalRateBps:'1200'}),await buy({origin:'SP'})],[['6000','0'],['14000','0'],['0','0'],['0','0']]);
    // Goods under substitution: R$ 1.000,00, IVA-ST of 40% and 18% inside the state. It replaces the DIFAL.
    const early=(meta,values={},tax='ANTECIPACAO')=>sn(tax,'COMPRA',values,{origin:'MG',csosn:'102',...meta}),regular={csosn:'',cst:'00',stMarginBps:'4000'};
    assert.deepEqual([await early({}),await early({stMarginBps:'4000'}),await early(regular,{icmsBaseCents:'100000',icmsCents:'12000'}),await early({stMarginBps:'4000'},{},'DIFAL'),
      await early({csosn:'500',stMarginBps:'0'},{},'DIFAL')],[['0','0'],['13200','0'],['15044','0'],['0','0'],['6000','0']]);
    await assert.rejects(()=>early({csosn:'500'}),/Informe o IVA-ST/);
    assert.deepEqual([await sn('ICMS_ST','REVENDA',{icmsStBaseCents:'140000',icmsStCents:'7200'},{csosn:'202'}),await sn('DAS','REVENDA',{icmsStCents:'7200'},{csosn:'202'}),
      await sn('ICMS_ST','REVENDA',{},{csosn:'102'}),await sn('ICMS_ST','SERVICO_PRESTADO'),await sn('ANTECIPACAO','SERVICO_TOMADO'),await sn('ANTECIPACAO','REVENDA',{},{csosn:'102'})],
      [['7200','0'],['5603','0'],['0','0'],null,null,null]);
    // Barred from the DAS: regular ICMS and ISS, and no DIFAL on goods for resale.
    const goods={icmsBaseCents:'100000',icmsCents:'18000'};
    assert.equal(await sn('ICMS','REVENDA',goods,{cst:'00'}),null);
    assert.deepEqual([await sn('ICMS','REVENDA',goods,{cst:'00'},'EXCEEDED'),await sn('ICMS','COMPRA',goods,{cst:'00'},'EXCEEDED'),await sn('DAS','REVENDA',goods,{cst:'00'},'EXCEEDED'),
      await sn('ISS','SERVICO_PRESTADO',{issBaseCents:'100000',issCents:'5000'},{},'EXCEEDED'),await sn('DIFAL','COMPRA',goods,{cst:'00',origin:'MG'},'EXCEEDED')],
      [['18000','0'],['0','18000'],[month==='2027-02'?'3698':'3688','0'],['5000','0'],null]);
  }
  // Bahia: goods for resale pay the partial anticipation, and goods for use pay DIFAL. Only the Simples and Bahia have these taxes.
  for(const month of ['2027-02','2027-03']){
    const buy=(regime,tax,meta={},values={icmsBaseCents:'100000',icmsCents:'12000'})=>invoice(regime,month,tax,'COMPRA',values,{origin:'GO',destination:'BA',cst:'00',...meta},{rbt12Cents:'35000000'});
    for(const regime of ['PRESUMIDO','REAL'])assert.deepEqual([await buy(regime,'ANTECIPACAO'),await buy(regime,'ANTECIPACAO',{origin:'SP',stMarginBps:'4000'},{icmsBaseCents:'100000',icmsCents:'7000'}),
      await buy(regime,'DIFAL',{purchaseUse:'USE'}),await buy(regime,'DIFAL'),await buy(regime,'DIFAL',{destination:'SP'}),await invoice(regime,month,'ANTECIPACAO','SERVICO_TOMADO',{})],
      [['8500','0'],['26574','0'],['9409','0'],['0','0'],null,null]);
    const own={cst:'',csosn:'102'};
    assert.deepEqual([await buy('SIMPLES','ANTECIPACAO',own,{}),await buy('SIMPLES','ANTECIPACAO',{...own,origin:'SP'},{}),await buy('SIMPLES','DIFAL',{...own,purchaseUse:'USE'},{}),await buy('SIMPLES','DIFAL',{...own,purchaseUse:'ASSET'},{})],
      [['8500','0'],['13500','0'],['8500','0'],['0','0']]);
    assert.deepEqual(await invoice('REAL',month,'ICMS','REVENDA',{icmsBaseCents:'100000',icmsCents:'20500'},{origin:'BA',destination:'BA',cst:'00'}),['20500','0']);
  }
  // IBS of the barred company: 0.1% on sales and credit on purchases, from March on. CBS stays in the DAS.
  const ibs=(operation,values,meta,status='EXCEEDED')=>invoice('SIMPLES','2027-03','IBS',operation,{reformBaseCents:'100000',...values},{taxClass:'000001',reformCst:'000',...meta},
    {rbt12Cents:'35000000',sublimitStatus:status});
  assert.deepEqual([await ibs('REVENDA'),await ibs('SERVICO_PRESTADO'),await ibs('COMPRA',{},{supplierRegime:'NORMAL'}),await ibs('COMPRA',{ibsSimplesCents:'15'},{supplierRegime:'SIMPLES'}),
    await ibs('SERVICO_TOMADO',{},{supplierRegime:'MEI'}),await ibs('REVENDA',{},{},'WITHIN')],[['100','0'],['100','0'],['0','100'],['0','15'],['0','0'],null]);
  await assert.rejects(()=>ibs('REVENDA',{},{taxClass:'200001'}));
  // The rule of ISS must not hide the missing decision about PIS on services taken.
  await assert.rejects(()=>invoice('REAL','2027-01','PIS','SERVICO_TOMADO',{pisBaseCents:'100000'}),/sem enquadramento/);
  assert.equal(await credit('REAL','2027-01','COFINS','COMPRA','100000'),'7600');
  // CSLL over R$ 100.000,00: 12% and 32% of revenue at 9%, or profit less 30% of the negative base.
  assert.deepEqual([await tax('PRESUMIDO','2027-06','CSLL','REVENDA','10000000'),await tax('PRESUMIDO','2027-06','CSLL','SERVICO_PRESTADO','10000000')],['108000','288000']);
  const result={ruleCode:'CSLL_RESULTADO',accountingLossCents:'0',additionsCents:'0',exclusionsCents:'0',lossCarryforwardCents:'5000000'};
  assert.equal(await tax('REAL','2027-06','CSLL','RESULTADO','10000000',result),'630000');
  assert.equal(await tax('REAL','2027-06','IRPJ','RESULTADO','10000000',{...result,ruleCode:'RESULTADO'}),'1150000');
  // R$ 2 million in the quarter: R$ 750,000 above the limit carries a higher presumption.
  assert.deepEqual([await tax('PRESUMIDO','2027-06','IRPJ','REVENDA','200000000'),await tax('PRESUMIDO','2027-06','CSLL','REVENDA','200000000'),
    await tax('PRESUMIDO','2027-02','CSLL','REVENDA','200000000')],['3700000','2322000','2241000']);
  assert.equal(await credit('PRESUMIDO','2027-01','COFINS','COMPRA','100000'),'0');
  await assert.rejects(()=>run('REAL','2027-01','PIS','SERVICO_TOMADO','100000'));
  // (350.000 x 7,30% - 5.940) / 350.000 over R$ 10.000,00. The total is the same in both periods.
  const before=await run('SIMPLES','2027-02','DAS','REVENDA','1000000',{rbt12Cents:'35000000'}),after=await run('SIMPLES','2027-03','DAS','REVENDA','1000000',{rbt12Cents:'35000000'});
  assert.deepEqual([before.totalTaxCents,after.totalTaxCents],['56029','56029']);
  assert.equal(before.lines[0].components.dasCBSCents,undefined);
  assert.equal(after.lines[0].components.dasCBSCents,'8589');
  // R$ 4 million: the user says whether ICMS, ISS and IBS are still in the DAS.
  const high=(competence,operation,extra={})=>run('SIMPLES',competence,'DAS',operation,'10000000',{rbt12Cents:'400000000',...extra});
  const inside=await high('2027-03','INDUSTRIALIZACAO',{sublimitStatus:'WITHIN'}),outside=await high('2027-03','REVENDA',{sublimitStatus:'EXCEEDED'});
  assert.deepEqual([inside.totalTaxCents,inside.lines[0].components.annex,outside.totalTaxCents,outside.lines[0].components.excludedTaxes],['1352996','Anexo I','945000',undefined]);
  assert.equal((await high('2027-03','SERVICO_PRESTADO',{sublimitStatus:'WITHIN'})).lines[0].components.dasISSCents,'500000');
  await assert.rejects(()=>high('2027-03','REVENDA'),/impedida/);
  await assert.rejects(()=>high('2027-02','REVENDA',{sublimitStatus:'WITHIN'}),/acima do limite/);
  await assert.rejects(()=>high('2027-03','REVENDA',{rbt12Cents:'480000001',sublimitStatus:'WITHIN'}),/acima do limite/);
  await assert.rejects(()=>run('SIMPLES','2027-02','DAS','INDUSTRIALIZACAO','1000000',{rbt12Cents:'35000000'}));
  console.log('Cálculos de 2027 OK: janeiro e fevereiro com PIS/Cofins, março em diante com CBS e IBS, ICMS de todos os estados, IPI e ISS pela nota, DIFAL, antecipação de SP e da Bahia, ICMS-ST, retenção e IBS fora do DAS no Simples, dezembro de 2026 preservado');
}
try{
  await db.withTenantContext(user,tenant,async()=>{
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[tenant+':orbe-demo-2026']);
    await record();
    if(!apply){await prove();throw rollback;}
  });
  console.log(drafts.length,'rascunhos gravados. Nenhum foi aprovado ou ativado.');
}catch(error){if(error!==rollback)throw error;console.log('Simulação concluída. Nada foi gravado.');}
finally{await db.onModuleDestroy();}
