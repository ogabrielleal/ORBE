// Local integration regressions. Requires the DEMO26 fixtures. All writes are rolled back.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';


const root=resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const local=new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1'].includes(local.hostname)&&local.pathname==='/orbe'&&
  ['development','test',undefined].includes(process.env.NODE_ENV)&&
  (process.env.ORBE_DOCUMENT_STORAGE_DRIVER??'local')==='local','Use apenas o ambiente local de desenvolvimento.');
const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
const {signRequestContext}=await import('../apps/api/dist/database/request-context-signature.js');
const {EnginesService}=await import('../apps/api/dist/engines/engines.service.js');
const {PayrollPiiCryptoService}=await import('../apps/api/dist/engines/payroll/pii-crypto.service.js');
const {DepartmentDashboardController}=await import('../apps/api/dist/engines/department-dashboard.controller.js');
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const types=new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const pool=new pg.Pool({connectionString:local.href,types});
const db=new TenantDatabaseService(pool);
const engine=new EnginesService(db,new PayrollPiiCryptoService());
const dashboard=new DepartmentDashboardController(db,engine);
const tenant='00000000-0000-4000-8000-000000000001';
const user=process.env.ORBE_AUTOMATION_USER_ID;
const one=async(sql,args=[])=>{
  const {rows}=await db.query(sql,args);
  assert.equal(rows.length,1,'Registro local indisponível ou ambíguo.');
  return rows[0];
};
const as=async actor=>{
  const issuedAt=(await one("SELECT current_setting('app.context_issued_at') AS issued")).issued;
  const ctx=signRequestContext(actor,tenant,issuedAt,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",
    [ctx.userId,ctx.issuedAt,ctx.signature]);
  assert.equal((await one('SELECT core.current_user_id() AS id')).id,actor);
};
const rollback=new Error('apenas leitura e testes temporários');
const reviewerId=async()=> (await one("SELECT id FROM core.users WHERE email='revisor@orbe.local'")).id;
try{
  await db.withTenantContext(user,tenant,async()=>{
    const reviewer=await reviewerId();
    const check=async(label,work)=>{
      if(process.argv[2]&&!label.startsWith(process.argv[2]))return;
      await db.query('SAVEPOINT probe');
      try{
        const result=await work();
        if(label==='P1_null')assert.deepEqual(result,['400000','363142','closed']);
        if(label==='P1_UNPAID')assert.deepEqual(result,['0','0','closed']);
        console.log('OK',label,result??'');
      }finally{await db.query('ROLLBACK TO SAVEPOINT probe');}
    };
    const review=async fn=>{
      await db.query('SAVEPOINT review_action');
      try{
        await as(reviewer);
        const result=await fn();
        await as(user);
        return result;
      }catch(error){
        await db.query('ROLLBACK TO SAVEPOINT review_action');
        throw error;
      }finally{await db.query('RELEASE SAVEPOINT review_action');}
    };
    const account=await one("INSERT INTO crm.client_accounts(tenant_id,legal_name) VALUES($1,'AUDITORIA-ROLLBACK') RETURNING id",[tenant]);
    const {id}=await one("INSERT INTO core.establishments(tenant_id,client_account_id,cnpj,legal_name) VALUES($1,$2,'11222333000181','AUDITORIA-ROLLBACK') RETURNING id",[tenant,account.id]);
    const competence='2026-09',period={establishmentId:id,competence},entryDate=competence+'-30';
    const prefs={fiscalPack:'DEMO26-DAS',regimeCode:'SIMPLES',jurisdictionType:'FEDERAL',jurisdictionCode:'BR'};
    await db.query('INSERT INTO engine.calculation_defaults(tenant_id,establishment_id,preferences,updated_by) VALUES($1,$2,$3::jsonb,$4)',[tenant,id,JSON.stringify(prefs),user]);
    const basic={...period,rulePackCode:prefs.fiscalPack,regimeCode:prefs.regimeCode,jurisdiction:{type:'FEDERAL',code:'BR'},taxCode:'DAS',rbt12Cents:'12000000'};
    const makeBatch=async (gross='1000000',ix=1,mixed=false)=>{
      const tag='AUDITORIA-TEMP-'+ix;
      const hash=String(ix).repeat(64);
      const src=await one(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,department_code,scan_status)
        VALUES($1,$2,'controle.xml','application/xml',1,$3,'FISCAL','clean') RETURNING id`,[tenant,tag,hash]);
      const valid={sourceDocumentId:src.id,documentType:'OTHER',documentKey:tag,issuedAt:entryDate,
        competence,grossAmountCents:gross,contentHash:hash,normalizedPayload:{metadata:{operation:'REVENDA'}}};
      const docs=[valid];
      if(mixed){
        const other=await one(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,department_code,scan_status)
          VALUES($1,$2,'rejeitado.xml','application/xml',1,$3,'FISCAL','clean') RETURNING id`,[tenant,tag+'-X','a'.repeat(64)]);
        docs.push({...valid,documentKey:tag+'-X',sourceDocumentId:other.id,contentHash:'a'.repeat(64)});
      }
      const batch=await engine.createFiscalDocumentBatch(user,{...period,documents:docs});
      const [doc,other]=await engine.listFiscalDocuments({batchId:batch.id});
      await review(()=>engine.reviewFiscalDocument(reviewer,doc.id,'validated'));
      if(other){
        await assert.rejects(review(()=>engine.reviewFiscalDocument(reviewer,other.id,'rejected')),{status:400});
        await review(()=>engine.reviewFiscalDocument(reviewer,other.id,'rejected','Fora do escopo da operação de teste'));
      }
      return batch.id;
    };
    const calc=()=>engine.calculateFiscal(user,{...basic,items:[{lineId:'1',amountCents:'1000000',rbt12Cents:basic.rbt12Cents,metadata:{operation:'REVENDA'}}]});
    const {id:employerId}=await engine.createPayrollEmployer({establishmentId:id,payrollCode:'TEMP-AUDITORIA'});
    const {id:employeeId}=await engine.createPayrollEmployee(employerId,{fullName:'Teste de fluxo',employeeCode:'TEMP-AUDITORIA',
      cpf:'52998224725',admissionDate:'2025-01-01',monthlySalaryCents:'400000',categoryCode:'CLT'});
    const monthly=()=>engine.calculatePayroll(user,{employerId,competence,rulePackCode:'DEMO26-FOLHA',runType:'MONTHLY',employees:[{employeeId,events:[]}]});
    for(const absence of [null,'UNPAID','SICK_LEAVE']){
      await check('P1_'+absence,async()=>{
        if(absence){
          const leave=await engine.createLeavePeriod(user,employeeId,{leaveType:absence,startsOn:'2026-09-01',endsOn:'2026-09-30',requestedDays:30});
          await review(()=>engine.reviewLeavePeriod(reviewer,leave.id,'approved'));
        }
        if(absence==='SICK_LEAVE')return assert.rejects(monthly,/afastamento/i);
        const r=await monthly();
        await review(()=>engine.approvePayrollRun(reviewer,r.payrollRun.id));
        await engine.closePayrollRun(user,r.payrollRun.id);
        const closed=await engine.closePayrollPeriod(user,{employerId,competence});
        return [r.result.totalGrossCents,r.result.totalNetCents,closed.status];
      });
    }
    await check('P1_parcial',async()=>{
      const leave=await engine.createLeavePeriod(user,employeeId,{leaveType:'UNPAID',startsOn:'2026-08-30',endsOn:'2026-09-15',requestedDays:17});
      await assert.rejects(monthly,/pendente/i);
      await review(()=>engine.reviewLeavePeriod(reviewer,leave.id,'approved'));
      const r=await monthly();
      assert.equal(r.result.totalGrossCents,'200000');
      assert.equal(r.result.employees[0].unpaidDays,15);
    });
    const special=(runType,params,month=competence)=>engine.calculateSpecialPayroll(user,{employerId,competence:month,
      rulePackCode:'DEMO26-FOLHA',runType,employees:[{employeeId,...params}]});
    const finish=async r=>{
      await review(()=>engine.approvePayrollRun(reviewer,r.payrollRun.id));
      await engine.closePayrollRun(user,r.payrollRun.id);
    };
    await check('P1_sobreposicao',async()=>{
      const leave=(type,start,end)=>engine.createLeavePeriod(user,employeeId,{leaveType:type,startsOn:'2026-09-'+start,
        endsOn:'2026-09-'+end,requestedDays:end-start+1});
      const granted=await leave('VACATION',10,14);
      await review(()=>engine.reviewLeavePeriod(reviewer,granted.id,'approved'));
      await assert.rejects(leave('UNPAID',14,19),{status:409});
      const unpaid=await leave('UNPAID',15,19);
      await review(()=>engine.reviewLeavePeriod(reviewer,unpaid.id,'approved'));
      await finish(await special('VACATION',{days:0}));
      const pay=await monthly();
      const slip=pay.result.employees[0];
      assert.equal(slip.remainingDays,20);
      assert.equal(slip.unpaidDays,5);
      assert.equal(slip.absencePeriods.length,2);
      await finish(pay);
      await engine.closePayrollPeriod(user,{employerId,competence});
    });
    await check('P2_simulacao',async()=>{
      const preview=await special('VACATION',{days:30});
      assert.equal(preview.simulation,true);
      assert.equal(preview.payrollRun,undefined);
      assert.equal((await engine.listPayrollRuns(employerId)).length,0);
      await assert.rejects(special('VACATION',{days:0}),{status:409});
      assert.equal((await monthly()).result.totalGrossCents,'400000');
    });
    await check('P3_corte',async()=>{
      const advance=params=>special('THIRTEENTH',{installment:'ADVANCE',automaticDates:true,...params},'2026-11');
      await db.query('SAVEPOINT cutoff');
      const actual=await advance({});
      assert.equal(actual.result.employees[0].calendar.avos,11);
      assert.equal(actual.result.employees[0].calendar.through,'2026-11-30');
      await db.query('ROLLBACK TO SAVEPOINT cutoff');
      const projected=await advance({countThroughDate:'2026-12-31'});
      assert.equal(projected.result.employees[0].calendar.avos,12);
      assert.equal(projected.result.totalGrossCents,'200000');
      await finish(projected);
      await assert.rejects(advance({}),{status:409});
      const final=await special('THIRTEENTH',{installment:'FINAL',automaticDates:true},'2026-12');
      assert.equal(final.result.employees[0].advanceRunId,projected.payrollRun.id);
    });
    const batchCalc=documentBatchId=>engine.calculateFiscal(user,{...basic,useBatchItems:true,documentBatchId});
    const assessment=async value=>(await one('SELECT id FROM tax.assessments WHERE tenant_id=$1 AND execution_id=$2',[tenant,value.executionId])).id;
    const approveTax=async result=>{
      const taxId=await assessment(result);
      return review(()=>engine.approveTaxAssessment(reviewer,taxId));
    };
    await check('F1_lote',async()=>{
      const batch=await makeBatch();
      const preview=await dashboard.fiscal({...period,rbt12Cents:basic.rbt12Cents});
      assert.equal(preview.fiscal.taxes[0].tax,'40000');
      await assert.rejects(engine.closeFiscalPeriod(user,period),/sem apuração/);
      await assert.rejects(engine.calculateFiscal(user,{...basic,documentBatchId:batch,items:[]}),{status:400});
      const result=await batchCalc(batch);
      await assert.rejects(engine.closeFiscalPeriod(user,period),{status:409});
      await approveTax(result);
      await engine.closeFiscalPeriod(user,period);
    });
    await check('F1_rejeicao_parcial',async()=>{
      const batch=await makeBatch('1000000',1,true);
      const preview=await dashboard.fiscal({...period,rbt12Cents:basic.rbt12Cents});
      assert.equal(preview.fiscal.documents,1);
      assert.equal(preview.fiscal.taxes[0].tax,'40000');
      await assert.rejects(engine.closeFiscalPeriod(user,period),/sem apuração/);
      const result=await batchCalc(batch);
      assert.equal(result.result.totalTaxCents,'40000');
      await approveTax(result);
      await engine.closeFiscalPeriod(user,period);
    });
    await check('F2_F4_origem',async()=>{
      const first=await calc();
      await assert.rejects(calc,/já apurada/);
      await approveTax(first);
      await assert.rejects(calc,/já apurada/);
      const distinct=await engine.calculateFiscal(user,{...basic,items:[{lineId:'2',amountCents:'1000000',
        rbt12Cents:basic.rbt12Cents,metadata:{operation:'REVENDA'}}]});
      assert.equal(distinct.result.totalTaxCents,first.result.totalTaxCents);
      await approveTax(distinct);
      await engine.closeFiscalPeriod(user,period);
    });
    await check('F3_arredondamento',async()=>{
      const a=await makeBatch('13'),b=await makeBatch('13',2);
      const panel=()=>dashboard.fiscal({...period,rbt12Cents:basic.rbt12Cents});
      assert.deepEqual((await panel()).fiscal.taxes.map(t=>t.tax),['1']);
      const grouped=await batchCalc(a);
      assert.equal(grouped.result.totalTaxCents,'1');
      assert.equal(grouped.result.lines.length,2);
      await assert.rejects(batchCalc(b),{status:409});
      await approveTax(grouped);
      assert.deepEqual((await panel()).fiscal.taxes.map(t=>t.tax),['1']);
      const extra=await makeBatch('13',3);
      assert.equal((await panel()).fiscal.taxes.find(t=>t.status==='preview').tax,'1');
      const revised=await batchCalc(extra);
      assert.equal(revised.result.totalTaxCents,'1');
      await approveTax(revised);
      await engine.closeFiscalPeriod(user,period);
    });
    const cash='AUD.CAIXA.'+id.slice(0,8),sales='AUD.VENDAS.'+id.slice(0,8);
    await engine.createChartAccount({accountCode:cash,accountName:'Caixa',accountType:'ASSET',normalSide:'DEBIT'});
    await engine.createChartAccount({accountCode:sales,accountName:'Receita',accountType:'REVENUE',normalSide:'CREDIT'});
    const post=async draft=>{
      await review(()=>engine.approveJournal(reviewer,draft.journalEntry.id));
      return engine.postJournal(user,draft.journalEntry.id);
    };
    const entry=async amount=>post(await engine.validateJournal(user,{...period,entryDate,description:'Teste de fechamento',
      lines:[{accountCode:cash,debitCents:amount,creditCents:'0'},{accountCode:sales,creditCents:amount,debitCents:'0'}]}));
    const closeBooks=()=>engine.closeAccountingPeriod(user,period);
    const sign=execution=>review(()=>engine.approveAccountingExecution(reviewer,execution.executionId));
    const statement=statementType=>engine.calculateStatement(user,{...period,statementType,
      mapping:[{lineType:'DETAIL',label:'Controle',lineCode:'BASE',accountCodes:[statementType==='INCOME_STATEMENT'?sales:cash]}]});
    await check('C1_concorrencia',async()=>{
      await calc();
      // A second connection cannot acquire the close lock during calculation.
      const other=await pool.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired',[tenant+':books:'+id]);
      assert.equal(other.rows[0].acquired,false);
    });
    await check('C1_ordem',async()=>{
      const r=await calc();
      await assert.rejects(closeBooks,/Fiscal/);
      await approveTax(r);
      await assert.rejects(closeBooks,/Fiscal/);
      await engine.closeFiscalPeriod(user,period);
      await assert.rejects(closeBooks,/approved fiscal assessments/);
      const sourceId=await assessment(r);
      const integrate=()=>engine.createFiscalJournalDraft(user,sourceId,{entryDate,debitAccountCode:cash,creditAccountCode:sales});
      await post(await integrate());
      await assert.rejects(integrate(),{status:409});
      await closeBooks();
      await assert.rejects(entry('500'),{status:409});
    });
    await check('C1_folha',async()=>{
      const r=await monthly();
      await assert.rejects(closeBooks,/Pessoal/);
      await finish(r);
      await assert.rejects(closeBooks,/Pessoal/);
    });
    await check('C1_sem_movimento',async()=>{
      await closeBooks();
      await assert.rejects(calc,{status:409});
      await assert.rejects(monthly,{status:409});
      await assert.rejects(makeBatch(),{status:409});
      await assert.rejects(engine.createTimeEntry(user,employeeId,{workDate:entryDate,rubricCode:'EXTRA',quantityMilli:1000}),{status:409});
      await assert.rejects(engine.createLeavePeriod(user,employeeId,{leaveType:'UNPAID',startsOn:'2026-08-31',endsOn:'2026-09-01',requestedDays:2}),{status:409});
    });
    for(const kind of ['INCOME_STATEMENT','CASH_FLOW','BALANCE_SHEET']){
      await check('C2_'+kind,async()=>{
        await entry('100000');
        const old=await statement(kind);
        assert.equal(old.result.totalCents,'100000');
        await sign(old);
        await entry('50000');
        const [report]=await dashboard.statements(period);
        assert.equal(report.stale,true);
        assert.equal(report.difference,'50000');
        await assert.rejects(closeBooks,/desatualizada/);
        const updated=await statement(kind);
        assert.equal(updated.result.totalCents,'150000');
        await assert.rejects(closeBooks,{status:409});
        await sign(updated);
        assert.equal((await one("SELECT status FROM engine.executions WHERE tenant_id=$1 AND id=$2",[tenant,old.executionId])).status,'approved');
        assert.deepEqual((await dashboard.statements(period)).map(r=>r.total),['150000']);
        await closeBooks();
        await assert.rejects(statement(kind),{status:409});
        await assert.rejects(engine.validateJournal(user,{establishmentId:id,competence:'2026-08',
          entryDate:'2026-08-31',description:'Retroativo no intervalo de demonstração fechada',
          lines:[{accountCode:cash,debitCents:'1',creditCents:'0'},{accountCode:sales,debitCents:'0',creditCents:'1'}]}),
          /demonstração já fechada/);
      });
    }
    await check('C2_revisao',async()=>{
      await entry('100000');
      const draft=await statement('INCOME_STATEMENT');
      await entry('50000');
      await assert.rejects(sign(draft),/desatualizada/);
      await sign(await statement('INCOME_STATEMENT'));
      await closeBooks();
    });
    const movement=(amountCents,id='EXT-1')=>({id,amountCents,date:entryDate});
    const reconcile=(amount,previous)=>engine.reconcile(user,{...period,accountCode:cash,bank:[movement(amount)],
      ...(previous?{replacesExecutionId:previous.executionId,reason:'Correção do extrato'}:{})});
    await check('C3_substituicao',async()=>{
      await entry('10000');
      const wrong=await reconcile('9000');
      assert.equal(wrong.result.status,'REQUIRES_REVIEW');
      assert.equal(wrong.result.differenceCents,'-1000');
      await assert.rejects(sign(wrong),{status:409});
      await assert.rejects(reconcile('10000'),{status:409});
      await assert.rejects(closeBooks,{status:409});
      const corrected=await reconcile('10000',wrong);
      assert.equal(corrected.result.status,'RECONCILED');
      await assert.rejects(closeBooks,{status:409});
      await sign(corrected);
      const history=await dashboard.reconciliations(period);
      assert.equal(history.find(h=>h.id===wrong.executionId).status,'superseded');
      assert.equal(history.find(h=>h.id===corrected.executionId).previous,wrong.executionId);
      await closeBooks();
    });
    await check('C4_sem_razao',async()=>{
      await assert.rejects(engine.reconcile(user,{...period,bank:[movement('10000')],ledger:[movement('10000')]}),{status:400});
      await assert.rejects(reconcile('10000'),/lançamentos postados/);
      await entry('10000');
      const ok=await reconcile('10000');
      await sign(ok);
      await entry('3000');
      await assert.rejects(closeBooks,/razão atual/);
      const revision=await engine.reconcile(user,{...period,accountCode:cash,bank:[movement('10000'),movement('3000','EXT-2')],
        replacesExecutionId:ok.executionId,reason:'Movimento posterior'});
      await sign(revision);
      await closeBooks();
    });
    throw rollback;
  });
}catch(e){if(e!==rollback)throw e;
await db.withTenantContext(user,tenant,async()=>assert.equal((await one("SELECT count(*)::int AS n FROM core.establishments WHERE tenant_id=$1 AND legal_name='AUDITORIA-ROLLBACK'",[tenant])).n,0));
console.log('Reversão verificada');
}finally{await pool.end();}
