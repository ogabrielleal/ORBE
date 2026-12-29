import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function checkIsolation({db,service,ctrl,tenant,firms,user,invoke}){
  const {ExpansionService}=await import('../../apps/api/dist/expansion/expansion.service.js');
  const {IrpfService}=await import('../../apps/api/dist/expansion/irpf.service.js');
  const {ProductionService}=await import('../../apps/api/dist/production/production.service.js');
  const {DepartmentDashboardController}=await import('../../apps/api/dist/engines/department-dashboard.controller.js');
  const {IdentityService}=await import('../../apps/api/dist/identity/identity.service.js');
  const other='d1000000-0000-4000-8000-000000000001';
  const [a,b]=firms;
  const actor=user(1);
  const work=fn=>db.withTenantContext(actor,tenant,fn);
  const never=async()=>assert.fail('Unexpected access');
  for(const n of [3,4]) await assert.rejects(db.withTenantContext(user(n),tenant,never),{status:403});
  await assert.rejects(db.withTenantContext(actor,other,never),{status:403});
  await assert.rejects(invoke(ctrl.constructor,'dashboard',2,tenant,never),{status:403});
  await invoke(DepartmentDashboardController,'fiscal',2,tenant,async()=>true);
  await assert.rejects(invoke(DepartmentDashboardController,'payroll',2,tenant,never),{status:403});
  await assert.rejects(db.withTenantContext(actor,tenant,never,{permissions:[],features:['qa.unavailable']}),{status:403});
  await assert.rejects(db.withTenantContext(actor,tenant,never,{permissions:['expansion.read','qa.unavailable'],features:[]}),{status:403});
  const identity=new IdentityService(null,db);
  assert.deepEqual((await identity.listMemberships(user(5))).map(m=>m.tenantId).sort(),[tenant,other].sort());
  await db.withTenantContext(user(5),other,async()=>{
    const totals=await db.query('SELECT count(*)::int AS n FROM expansion.bpo_payables');
    assert.equal(totals.rows[0].n,0);
    assert.equal((await db.query('UPDATE expansion.bpo_payables SET description=description WHERE tenant_id=$1',[tenant])).rowCount,0);
  });
  await assert.rejects(db.withTenantContext(user(5),other,()=>db.query(`INSERT INTO expansion.bpo_receivables
    (tenant_id,establishment_id,receivable_code,payer_name,description,category_code,due_date,amount_cents,created_by)
    VALUES($1,$2,'isolated','QA','QA','QA',current_date,100,$3)`,[tenant,a,user(5)])),{code:'42501'});
  // More concurrent tasks than pool connections, including rejected contexts between successful ones.
  for (let round=0;round<3;round++) {
    await Promise.all(Array.from({length:30},async(_,index)=>{
      const kind=(index+round)%5;
      if(kind===0) return assert.rejects(db.withTenantContext(user(3),tenant,never),{status:403});
      const office=kind<3?tenant:other;
      const person=kind===1?actor:user(5);
      await db.withTenantContext(person,office,async()=>{
        const {rows:[scope]}=await db.query(`SELECT core.current_tenant_id() AS office,
          core.current_user_id() AS person, EXISTS(SELECT 1 FROM expansion.bpo_payables) AS visible`);
        assert.deepEqual(scope,{office,person,visible:office===tenant});
        assert.equal(db.currentTenantId(),office);
      });
    }));
  }
  console.log('Offices, active identity, revoked membership, plan, department and row policies OK');
  console.log('90 mixed-context checks at concurrency 30 OK');
  const projects=new ExpansionService(db);
  const tax=new IrpfService(db,null,projects);
  const accountId=await work(async()=>{
    const projectIds=[],cases=[];
    for(const firm of firms){
      const project=await projects.createEngagement(actor,{serviceType:'irpf',title:'QA company',establishmentId:firm});
      projectIds.push(project.id);
      const dossier=await db.query(`INSERT INTO expansion.irpf_cases
        (tenant_id,engagement_id,tax_year,declarant_name,cpf_ciphertext,cpf_blind_index,cpf_last4,created_by)
        VALUES($1,$2,2026,'QA',decode('00','hex'),$3,'0000',$4) RETURNING id`,
        [tenant,project.id,randomUUID().replaceAll('-','').repeat(2),actor]);
      cases.push(dossier.rows[0].id);
      const list=await projects.listEngagements({establishmentId:firm});
      assert.ok(list.length && list.every(r=>r.establishmentId===firm));
      const dashboard=await projects.dashboard(firm);
      assert.equal(dashboard.bpo.payable_balance_cents,(await service.dashboard(firm)).payableBalanceCents);
    }
    for(const [i,id] of firms.entries()){
      const list=await tax.listCases({establishmentId:id});
      assert.ok(list.some(c=>c.id===cases[i]) && !list.some(c=>c.id===cases[1-i]));
      assert.equal((await tax.getCase(cases[i],id)).id,cases[i]);
      await assert.rejects(tax.getCase(cases[1-i],id),{status:404});
      await assert.rejects(projects.getEngagement(projectIds[1-i],id),{status:404});
    }
    const ged=new ProductionService(db,{get:never},null);
    const pending=await db.query(`INSERT INTO docs.documents
      (tenant_id,storage_key,file_name,media_type,byte_size,sha256,uploaded_by,scan_status)
      VALUES ($1,'qa/pending','qa.xml','application/xml',1,repeat('a',64),$2,'pending') RETURNING id`,[tenant,actor]);
    await assert.rejects(ged.downloadDocument(pending.rows[0].id),{status:404});
    const account=await service.createBankAccount(actor,{establishmentId:a,accountName:'QA',bankName:'QA',accountMasked:'****0001'});
    assert.throws(()=>ctrl.reconcile({user:{id:actor}},{}),{status:400});
    await assert.rejects(service.runReconciliation(actor,account.id,b),{status:404});
    const seed=async(firm,amount,day)=>{
      const r=await db.query(`INSERT INTO expansion.bpo_payables
        (tenant_id,establishment_id,payable_code,payee_name,description,category_code,due_date,amount_cents,status,requested_by)
        VALUES($1,$2,$3,'QA','QA','QA',date '2040-06-10'+$4::int,$5,'approved',$6) RETURNING id`,[tenant,firm,randomUUID(),day,amount,actor]);
      return r.rows[0].id;
    };
    await seed(a,50000,7);
    const foreign=await seed(b,50000,0);
    await seed(a,60000,-7);
    await seed(a,60000,0);
    await seed(a,70000,8);
    await db.query(`INSERT INTO expansion.bpo_bank_transactions
      (tenant_id,bank_account_id,external_id,posted_at,description,amount_cents,direction,import_hash)
      SELECT $1,$2,'qa-'||n,DATE '2040-06-10','QA',
        CASE WHEN n<=2 THEN 50000 WHEN n=3 THEN 60000 ELSE 70000 END,
        'debit',lpad(n::text,64,'0') FROM generate_series(1,255) n`,[tenant,account.id]);
    assert.ok((await service.listBankTransactions({accountId:account.id,establishmentId:a})).length>0);
    const movement=(await db.query("SELECT id FROM expansion.bpo_bank_transactions WHERE tenant_id=$1 AND bank_account_id=$2 AND amount_cents=50000 LIMIT 1",[tenant,account.id])).rows[0];
    assert.equal((await service.listBankTransactions({accountId:account.id,establishmentId:b})).length,0);
    await assert.rejects(service.matchTransaction(actor,movement.id,{targetType:'payable',targetId:foreign}),{status:409});
    return account.id;
  });
  const runs=await Promise.all([0,1].map(()=>work(()=>service.runReconciliation(actor,accountId,a))));
  assert.deepEqual(runs.map(r=>r.matchedPayables).sort(),[0,1]);
  assert.deepEqual(runs.map(r=>r.scanned).sort(),[254,255]);
  assert.ok(runs.every(r=>r.ambiguous===1));
  await work(async()=>{
    const result=await db.query(`SELECT p.establishment_id FROM expansion.bpo_bank_transactions t
      JOIN expansion.bpo_payables p ON t.tenant_id=p.tenant_id AND t.matched_payable_id=p.id
      WHERE t.tenant_id=$1 AND t.bank_account_id=$2`,[tenant,accountId]);
    assert.deepEqual(result.rows,[{establishment_id:a}]);
  });
  console.log('Two firms, dashboards, cases, pending document and two concurrent reconciliations of 255 movements OK');
}
