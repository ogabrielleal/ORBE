import assert from 'node:assert/strict';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import { randomUUID,randomBytes } from 'node:crypto';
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


const one = async (sql, args=[]) => {
  const { rows } = await db.query(sql,args);
  assert.equal(rows.length,1,sql);
  return rows[0];
};

const {SiegGateway,SiegController}=await import('../apps/api/dist/production/sieg.js');
const {ProductionService}=await import('../apps/api/dist/production/production.service.js');
const {ClamAvScannerService}=await import('../apps/api/dist/production/antivirus/clamav-scanner.service.js');
const memory=new Map();
const ged=new ProductionService(db,{driver:'local',async put(t,ext,bytes){
  const id=randomUUID();memory.set(id,bytes);return id;
},async delete(id){memory.delete(id);},async get(id){return memory.get(id);}},new ClamAvScannerService());
const {SiegSync,channels,intervalFor}=await import('../apps/api/dist/production/sieg-sync.js');
const run=fn=>db.withTenantContext(user,tenant,fn);
const period='2026-09';
const key=(c,m,n=1)=>'352609'+c+m+String(n).padStart(22,'0');
function sale(c,m,other,n=1,month=period){
  const sat=m==='59',cte=m==='57',type=sat?'CFe':cte?'CTe':'NFe',info=cte?'infCte':'inf'+type;
  const ide='<ide><mod>'+m+'</mod><tpAmb>1</tpAmb><natOp>VENDA</natOp><CFOP>5353</CFOP><toma3><toma>3</toma></toma3>'+
    (sat?'<dEmi>20260903</dEmi><nCFe>1</nCFe>':'<dhEmi>'+month+'-03T10:30:00-03:00</dhEmi><nCT>1</nCT><nNF>1</nNF>')+'</ide>';
  const items=cte?'<vPrest><vTPrest>50.00</vTPrest></vPrest>':'<det><prod><cProd>A</cProd><xProd>Caneta</xProd><NCM>96081000</NCM><CFOP>5102</CFOP><vProd>50.00</vProd><qCom>2</qCom></prod><vItem>50.00</vItem></det><total>'+
    (sat?'<vCFe>50.00</vCFe>':'<ICMSTot><vNF>50.00</vNF></ICMSTot>')+'</total>';
  return '<'+type+'><'+info+' Id="'+type+key(c,m,n)+'">'+ide+'<emit><CNPJ>'+c+'</CNPJ></emit><dest><CNPJ>'+other+'</CNPJ></dest>'+items+'</'+info+'></'+type+'>';
}
function event(c,m,status=135){
  if(m==='59')return '<CFeCanc><infCFe chCanc="CFe'+key(c,m)+'"><ide><tpAmb>1</tpAmb></ide><emit><CNPJ>'+c+'</CNPJ></emit></infCFe></CFeCanc>';
  const type=m==='57'?'CTe':'NFe',s=m==='57'?'CTe':'';
  const data='<tpAmb>1</tpAmb><ch'+type+'>'+key(c,m)+'</ch'+type+'><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento>';
  return '<procEvento'+type+'><evento'+s+'><infEvento>'+data+'<CNPJ>'+c+'</CNPJ></infEvento></evento'+s+'><retEvento'+s+'><infEvento>'+data+
    '<cStat>'+status+'</cStat><nProt>123456789012345</nProt></infEvento></retEvento'+s+'></procEvento'+type+'>';
}
const folder=await mkdtemp(resolve(tmpdir(),'orbe-sync-'));
const config=resolve(folder,'qa.json');
try{
  assert.match(process.env.ORBE_SIEG_QA_ID??'',/^orbe-qa-[a-f0-9]{12}$/);
  const marker=await pool.query("SELECT shobj_description(oid,'pg_database') AS tag FROM pg_database WHERE datname=current_database()");
  assert.equal(marker.rows[0].tag,process.env.ORBE_SIEG_QA_ID);
  const offices=(await run(()=>db.query("SELECT id,cnpj FROM core.establishments WHERE tenant_id=$1 AND status='active' AND legal_name IN ('Controle A · Teste ORBE','Controle B · Teste ORBE') ORDER BY legal_name",[tenant]))).rows;
  assert.equal(offices.length,2);
  const other=c=>offices.find(o=>o.cnpj!==c).cnpj;
  let provider,calls=[];
  delete process.env.ORBE_SIEG_CONFIG_FILE;
  process.env.ORBE_SIEG_PARTNER_FILE=config;
  await writeFile(config,JSON.stringify({clientId:'demo',secretKey:'qa',redirectUri:'http://localhost:3000/sieg-callback.html',encryptionKey:randomBytes(32).toString('base64')}));
  globalThis.fetch=async(url,options)=>{
    assert.ok(url.startsWith('https://api.sieg.com/api/v1/'));
    if(url.endsWith('/oauth/generate-token'))return Response.json({Data:{Token:'qa-'+JSON.parse(options.body).AccessToken}});
    if(url.endsWith('/oauth/revoke'))return new Response(null,{status:204});
    if(url.endsWith('/create-jwt'))return Response.json({token:'teste'});
    const f=JSON.parse(options.body),c=f.CnpjEmit??f.CnpjDest??f.CnpjTom??f.CnpjRem;
    calls.push(f);
    assert.equal(options.headers['X-OAuth-Token'],'qa-'+c);
    assert.equal(f.Take,50);
    assert.ok(url.endsWith(f.DataInicioEvento?'/baixar-eventos':'/baixar-xmls'));
    assert.ok(f.DataInicioEvento||f.DataUploadInicio);
    const response=provider(c,f);
    return response instanceof Response?response:Response.json(response.map(v=>Buffer.from(v).toString('base64')));
  };
  const controller=new SiegController(db),gateway=new SiegGateway(db);
  const asRole=async(code,fn)=>{
    const {actor}=await run(()=>one('SELECT mr.user_id actor FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE tenant_id=$1 AND r.code=$2 LIMIT 1',[tenant,code]));
    return db.withTenantContext(actor,tenant,fn);
  };
  for(const {id:establishmentId,cnpj} of offices){
    const consent=await asRole('partner-admin',()=>controller.authorize('begin',{establishmentId}));
    const state=new URL(consent.url).searchParams.get('state');
    await asRole('partner-admin',()=>controller.authorize('complete',{establishmentId,state,temporary:cnpj}));
  }
  const sync=new SiegSync(db,gateway,ged,engine),second=new SiegSync(db,gateway,ged,engine);
  const both=fn=>Promise.all(offices.map(({id,cnpj})=>run(()=>fn(id,cnpj))));
  const status=()=>both(id=>sync.status(id));
  await assert.rejects(asRole('orbe-coordinator',()=>sync.configure(offices[0].id,true)),{status:403});
  for(const s of await both(id=>sync.configure(id,true)))assert.ok(s.enabled&&s.manage);
  async function tick(model,events,handler,role='CnpjEmit',limited=false){
    provider=handler;calls=[];gateway.partner.client.limits.clear();
    const step=channels.findIndex(x=>x.model===model&&x.events===events&&x.role===role);
    assert.ok(step>=0);
    await run(()=>db.query("UPDATE integration.sieg_sync SET next_at=now(),step=$1 WHERE tenant_id=$2",[step,tenant]));
    await Promise.all([sync.tick(),second.tick()]);
    const states=await status();
    for(const s of states)if(limited)assert.match(s.error,/Limite/);else assert.equal(s.error,null);
    assert.equal(calls.length,states.filter(s=>s.enabled).length);
    for(const f of calls)assert.ok(f[role]);
  }
  assert.equal(intervalFor({from:'2026-01-01',until:'2026-01-30',skip:0},'2026-09-01').until,'2026-02-27');
  await tick('CTE',false,()=>new Response('',{status:429,headers:{'Retry-After':'125'}}),'CnpjEmit',true);
  await tick('CTE',false,c=>Array(50).fill(sale(c,'57',other(c))));
  await tick('CTE',false,(c,f)=>{assert.equal(f.Skip,50);return [sale(c,'57',other(c)),sale(other(c),'57',c)];});
  await tick('CTE',false,c=>[sale(other(c),'57',c)],'CnpjTom');
  await tick('CTE',false,c=>[sale(other(c),'57',c)],'CnpjDest');
  await tick('CFE',false,c=>[sale(c,'59',other(c))]);
  await tick('NFSE',false,c=>['<NFSe><infNFSe Id="S'+c+'"><dhEmi>2026-09-04</dhEmi><emit><CNPJ>'+c+'</CNPJ></emit><vServ>50.00</vServ><xDescServ>Consultoria</xDescServ></infNFSe></NFSe>']);
  await tick('NFCE',true,c=>[event(c,'65')]);
  await tick('NFCE',false,c=>[sale(c,'65',other(c))]);
  await tick('NFE',false,c=>[sale(c,'55',other(c)),sale(c,'55',other(c),2,'2026-01'),sale(c,'55',other(c),3).replace('50.00','43.00')]);
  for(const s of await status()){
    assert.equal(s.documents,8,JSON.stringify(s.files.map(x=>[x.model,x.outcome])));
    assert.equal(s.pending,2,JSON.stringify(s.files.map(x=>[x.model,x.outcome])));
    assert.ok(s.files.some(x=>x.outcome==='closed'));
  }
  const doc=(id,k)=>one('SELECT id,status,normalized_payload AS payload FROM tax.fiscal_documents WHERE tenant_id=$1 AND establishment_id=$2 AND document_key=$3',[tenant,id,k]);
  await both(async(id,c)=>{
    const cte=await doc(id,key(c,'57'));
    assert.equal(cte.payload.items[0].grossCents,'5000');
    assert.equal((await doc(id,key(other(c),'57'))).payload.items[0].direction,'ENTRADA');
    assert.equal((await doc(id,key(c,'59'))).payload.items[0].quantityMilli,'2000');
    const keyId=cte.payload.siegAnalysis.key;
    await assert.rejects(engine.reviewFiscalDocument(user,cte.id,'validated',undefined,undefined,{key:keyId,reasons:{}}),{status:400});
    await engine.reviewFiscalDocument(user,cte.id,'validated','Conferência QA',undefined,{key:keyId,reasons:{1:'Transporte conferido pelo revisor de teste'}});
  });
  await tick('CTE',true,c=>[event(c,'57',573),event(c,'57').replaceAll('110111','110110'),event(c,'57').replaceAll('<tpAmb>1','<tpAmb>2')]);
  for(const s of await status())assert.equal(s.cancellations,1);
  await tick('CTE',true,c=>[event(c,'57'),event(c,'57')]);
  await tick('CTE',true,c=>[event(other(c),'57')],'CnpjTom');
  await tick('CFE',false,c=>[event(c,'59')]);
  await tick('NFE',true,c=>[event(c,'55')]);
  await both(async(id,c)=>{
    const s=await sync.status(id);
    assert.equal(s.cancellations,5);assert.equal(s.skipped,4);
    const preview=await dashboard.fiscal({establishmentId:id,competence:period});
    for(const m of ['55','57','59','65']){
      const row=preview.documents.find(d=>d.key===key(c,m));
      assert.ok(row.cancelled&&!row.eligible,m);
    }
    const sat=await doc(id,key(c,'59'));
    await assert.rejects(engine.reviewFiscalDocument(user,sat.id,'validated'),{status:409});
    await engine.reviewFiscalDocument(user,sat.id,'rejected','Cancelamento confirmado');
    const cte=await doc(id,key(c,'57'));
    await assert.rejects(engine.checkSiegEvents(id,period),{status:409});
    await engine.reviewFiscalDocument(user,cte.id,'rejected','Cancelado depois da validação');
    await engine.checkSiegEvents(id,period);
    console.log('Empresa '+(offices[0].id===id?'A':'B'),s.documents,'XMLs,',s.cancellations,'cancelamentos,',s.pending,'para conferência,',s.skipped,'ignorados');
  });
  const {id:reviewer}=await run(()=>one("SELECT id FROM core.users WHERE email='revisor@orbe.local'"));
  const review=fn=>db.withTenantContext(reviewer,tenant,fn);
  const sourceUrl='https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico';
  const products=[['Canetas esferográficas','96081000',200],['Borrachas de apagar','40169200',300]];
  const pack=(await run(()=>one("SELECT preferences->>'fiscalPack' AS code FROM engine.calculation_defaults WHERE tenant_id=$1 AND establishment_id=$2",[tenant,offices[0].id]))).code;
  async function activate(draft){
    await review(()=>engine.approveRuleVersion(reviewer,draft.id));
    await run(()=>engine.activateRuleVersion(user,draft.id));
  }
  // Both control accounts start without any approved product labels.
  await tick('NFE',false,c=>[sale(c,'55','11111111000111',9,'2026-05')
    .replace('Caneta','Canetas esferográficas').replace('96081000','00000000')]);
  await both(async(id,c)=>{
    const row=(await doc(id,key(c,'55',9))).payload.siegAnalysis.items[0];
    assert.equal(row.evidence[0].tax,'NCM');
    assert.equal(row.changes[0].after,'96081000');
    assert.ok(row.issues.length);
  });
  for(const [i,{id}] of offices.entries()){
    await activate(await run(()=>engine.draftCatalog(user,{establishmentId:id,competence:i?'2026-08':'2026-07',pack,baseVersion:i+1,
      products:products.map(([description,ncm])=>({rule:'COMERCIO',description,match:{ncm},sourceUrl,
        legalBasis:'Resolução Gecex 272/2021 · NCM '+ncm+' · controle '+i}))})));
  }
  const original=await run(()=>one('SELECT v.* FROM engine.rule_versions v JOIN engine.rule_packs p ON p.id=v.rule_pack_id WHERE p.tenant_id=$1 AND p.code=$2 AND v.version_number=3',[tenant,pack]));
  const addVersion=(versionNumber,validFrom,validTo)=>run(()=>engine.createRuleVersion(user,original.rule_pack_id,
    {versionNumber,validFrom,validTo,rules:original.rules_json,sourceReferences:original.source_references})).then(activate);
  const month=i=>i?'2027-01':'2026-10';
  const invoice=(c,n)=>{
    const i=offices.findIndex(o=>o.cnpj===c);
    const items=products.map(([name,,price])=>{
      const amount=price*(i+1);
      return '<det><prod><xProd>'+name+'</xProd><NCM>00000000</NCM><CFOP>5102</CFOP><vProd>'+amount+'.00</vProd></prod>'+
        '<imposto><ICMS><ICMSSN102><CSOSN>102</CSOSN></ICMSSN102></ICMS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib>'+
        '<gIBSCBS><vBC>'+amount+'.00</vBC><vIBS>'+(amount/1000).toFixed(2)+'</vIBS><gCBS><vCBS>'+(amount*9/1000).toFixed(2)+
        '</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>';
    }).join('');
    return sale(c,'55','11111111000111',n,month(i)).replace('VENDA','REVENDA').replace(/<det>.*<\/det>/,items)
      .replace('<vNF>50.00','<vNF>'+500*(i+1)+'.00');
  };
  for(const [i,{id:establishmentId,cnpj}] of offices.entries()){
    if(i)await addVersion(5,'2027-01-01','2027-01-31');
    await tick('NFE',false,c=>c===cnpj?[invoice(c,10),invoice(c,11),invoice(c,10)]:[]);
    const competence=month(i),scope={establishmentId,competence,rbt12Cents:i?'12000000':'30000000'};
    const pending=(await run(()=>dashboard.fiscal(scope))).documents.filter(d=>d.synced);
    assert.equal(pending.length,2);
    const calculate=()=>run(()=>engine.calculateFiscal(user,{...scope,rulePackCode:pack,taxCode:'DAS',regimeCode:'SIMPLES',
      jurisdiction:{type:'FEDERAL',code:'BR'},useBatchItems:true,documentBatchId:pending[0].batch}));
    for(const d of pending){
      await assert.rejects(calculate(),/aguardando conferência/);
      assert.equal(d.analysis.items.length,2);
      const saved=await run(()=>doc(establishmentId,d.key));
      assert.equal(saved.payload.siegAnalysis.key,d.analysis.key);
      assert.equal(d.analysis.version,i?5:3);
      const changes=d.analysis.items.flatMap(({index,issues,changes,evidence})=>{
        assert.deepEqual(issues,[]);assert.equal(evidence.length,1);
        assert.equal(evidence[0].sourceUrl,sourceUrl);
        assert.ok(evidence[0].legalBasis.endsWith('controle '+i));
        assert.deepEqual(changes,[{index,field:'ncm',before:'00000000',after:products[index-1][1]}]);
        return changes;
      });
      const reason='Classificação de teste conferida com o catálogo da empresa';
      const submit=(corrections,k=d.analysis.key)=>review(()=>engine.reviewFiscalDocument(reviewer,d.id,'validated',reason,corrections,{key:k,reasons:{}}));
      await assert.rejects(submit(changes,'stale'),{status:409});
      await assert.rejects(submit(changes.slice(0,1)),{status:400});
      assert.equal((await run(()=>doc(establishmentId,d.key))).status,'received');
      await submit(changes);
      const reviewed=(await run(()=>doc(establishmentId,d.key))).payload;
      assert.ok(reviewed.siegReview.decisions.every(x=>x.accepted));
      assert.equal(reviewed.siegReview.userId,reviewer);
      assert.deepEqual(reviewed.items.map(x=>x.metadata.ncm),products.map(p=>p[1]));
      assert.equal(reviewed.items[0].reformBaseCents,String(20000*(i+1)));
      assert.equal(reviewed.items[0].ibsCents,String(20*(i+1)));
      assert.equal(reviewed.items[0].cbsCents,String(180*(i+1)));
    }
    if(!i){
      await addVersion(4,'2026-10-01','2026-12-31');
      await assert.rejects(calculate(),/pacote fiscal ou o regime mudou/);
      const changed=await run(()=>dashboard.fiscal(scope));
      assert.equal(changed.documents.filter(d=>d.recheck).length,2);
      assert.ok(!changed.fiscal.taxes.some(t=>t.status==='preview'));
      for(const d of changed.documents.filter(d=>d.recheck)){
        assert.equal(d.analysis.version,4);
        assert.ok(d.analysis.items.every(item=>item.changes.length===0));
        await review(()=>engine.reviewFiscalDocument(reviewer,d.id,'validated','Nova versão conferida',undefined,{key:d.analysis.key,reasons:{}}));
      }
    }
    const das=i?'8000':'5320';
    const preview=await run(()=>dashboard.fiscal(scope));
    assert.ok(preview.documents.filter(d=>d.synced).every(d=>d.reviewed?.decisions.every(v=>v.accepted)));
    assert.equal(preview.fiscal.taxes.find(t=>t.code==='DAS')?.tax,das,JSON.stringify(preview.fiscal.notices));
    const calc=await calculate();
    assert.equal(calc.result.netTaxCents,das);assert.equal(calc.result.lines.length,4);
    await assert.rejects(calculate(),{status:409});
    const assessment=await run(()=>one('SELECT id FROM tax.assessments WHERE tenant_id=$1 AND execution_id=$2',[tenant,calc.executionId]));
    const draft=()=>run(()=>engine.createFiscalJournalDraft(user,assessment.id,{entryDate:competence+'-30',debitAccountCode:'T26.3.02',creditAccountCode:'T26.2.01'}));
    await assert.rejects(draft(),{status:409});
    await review(()=>engine.approveTaxAssessment(reviewer,assessment.id));
    const journal=(await draft()).journalEntry;
    await review(()=>engine.approveJournal(reviewer,journal.id));
    await run(()=>engine.postJournal(user,journal.id));
    await assert.rejects(draft(),{status:409});
    const entry=await run(()=>one('SELECT sum(debit_cents)::text AS dr,sum(credit_cents)::text AS cr FROM accounting.journal_lines WHERE journal_entry_id=$1',[journal.id]));
    assert.deepEqual(entry,{dr:das,cr:das});
    const posted=await run(()=>dashboard.fiscal(scope));
    const linked=posted.fiscal.taxes.find(t=>t.id===assessment.id);
    assert.equal(linked.status,'approved');
    for(const d of pending){
      assert.ok(linked.covered.includes(d.batch));
      for(const item of d.items)assert.ok(linked.lines.find(line=>line.lineId===d.id+'-'+item.index));
    }
    console.log('SIEG → IA → revisão → DAS → diário',i?'B':'A',competence,'4 itens',entry);
  }
  // Advance the clock only, leaving the scheduler to choose the next query.
  provider=()=>[];
  await run(()=>db.query("UPDATE integration.sieg_sync SET step=0 WHERE tenant_id=$1",[tenant]));
  const seen=new Set();
  for(const channel of channels){
    calls=[];gateway.partner.client.limits.clear();
    await run(()=>db.query("UPDATE integration.sieg_sync SET next_at=now() WHERE tenant_id=$1",[tenant]));
    await sync.tick();assert.equal(calls.length,2);
    for(const f of calls){
      assert.equal(Boolean(f.DataInicioEvento),channel.events);
      assert.ok(f[channel.role]);
      seen.add([f.TipoXml,channel.role,channel.events].join('/'));
    }
  }
  assert.equal(seen.size,20);
  for(const s of await status())assert.ok(Date.parse(s.nextAt)-Date.now()>3500000);
  await asRole('partner-admin',()=>controller.authorize('disconnect',{establishmentId:offices[0].id}));
  assert.equal((await status())[0].enabled,false);
  await tick('CTE',false,()=>[]);
  assert.equal(calls[0].CnpjEmit,offices[1].cnpj);
  await both(id=>sync.configure(id,false));
  await tick('CTE',false,()=>[]);
  console.log('Concorrência, limite, paginação, duplicatas, isolamento, período fechado, revisão e pausa OK');
}finally{await pool.end();await unlink(config).catch(()=>{});await rmdir(folder);}
