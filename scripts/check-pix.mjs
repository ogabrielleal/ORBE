// Local disposable copy only. The bank is a test double and never makes a request.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {parseEnv} from 'node:util';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const url=new URL(process.env.DATABASE_URL);
const principal=new URL(parseEnv(readFileSync(resolve(root,'.env'),'utf8')).DATABASE_URL);
assert.ok(process.env.NODE_ENV==='test'&&url.hostname==='127.0.0.1'&&url.port&&url.port!=='5432'&&
  url.port!==principal.port&&!url.search&&process.env.ORBE_DISPOSABLE_DATABASE==='yes','Use uma cópia descartável e isolada.');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
const {PixCheckoutService}=await import('../apps/api/dist/saas/pix-checkout.service.js');
const {dynamicCode}=await import('../apps/api/dist/saas/pix-code.js');
const {inspectCharge}=await import('../apps/api/dist/saas/inter-pix.js');
const pool=new pg.Pool({connectionString:url.href});
const db=new TenantDatabaseService(pool);
const owner=process.env.ORBE_AUTOMATION_USER_ID;
const admin=fn=>db.withUserContext(owner,fn);
const buyer='00000000-0000-4000-8000-000000000009';
const input={cnpj:'11222333000181',legalName:'Controle do Pix',plan:'pix-essencial',cents:9990};
let paid=false, puts=0;
const bank={ready:true,mode:'sandbox',key:'teste',async charge(o,create){
  if(create)puts++;
  const c={txid:o.txid,chave:this.key,status:'ATIVA',valor:{original:'99.90'},pixCopiaECola:dynamicCode('pix.example.com/test','ORBE','TESTE'),
    calendario:{criacao:o.created_at.toISOString(),expiracao:1800}};
  if(paid){
    c.status='CONCLUIDA';
    c.pix=[{txid:o.txid,valor:'99.90',horario:new Date().toISOString(),endToEndId:'E'+'1'.repeat(31)}];
    for(const wrong of [{chave:'outra'},{txid:'outro'},{valor:{original:'1.00'}},{pix:[]},
      {pix:[{...c.pix[0],valor:'99.89'}]},{pix:[{...c.pix[0],devolucoes:[{}]}]},
      {pix:[{...c.pix[0],horario:'2000-01-01T00:00:00Z'}]},{pix:[...c.pix,...c.pix]}]){
      assert.equal(inspectCharge(o,{...c,...wrong},this.key).state,'review');
    }
  }
  return c;
}};
const service=new PixCheckoutService(db,bank);
const due=txid=>admin(()=>db.query('UPDATE saas.pix_orders SET next_check=now() WHERE txid=$1',[txid]));
try{
  const plans=(await service.catalog()).plans;
  assert.deepEqual(plans.map(x=>x.cents),[9990,19990,39990,79990]);
  assert.deepEqual(plans.map(x=>x.regularCents),[14990,29990,59990,99990]);
  assert.deepEqual(plans.map(x=>x.gb),[10,30,100,250]);
  assert.ok(plans.every(x=>x.months===6));
  await assert.rejects(service.start(owner,{...input,cents:4990}),{status:409});
  await assert.rejects(service.start(owner,{...input,cents:1}),{status:409});
  await assert.rejects(service.start(owner,{...input,cnpj:'000'}),{status:400});
  const sandbox=await service.start(owner,input);
  assert.equal(sandbox.status,'pending');
  assert.ok(sandbox.description.includes(input.legalName)&&sandbox.description.includes(input.cnpj));
  await assert.rejects(service.check(buyer,sandbox.txid),{status:404});
  await due(sandbox.txid);paid=true;
  await service.reconcile();
  const simulated=await service.check(owner,sandbox.txid);
  assert.equal(simulated.status,'simulated');assert.equal(simulated.tenantId,null);
  bank.mode='production';paid=false;
  input.automatic=true;
  const debits=[];
  let issued=0,revoked=false,bankState='ATIVA',billCanceled=false;
  const auto={
    mode:'production',enabled:true,
    create:async()=> 'RN1234567820240115abcdefghijk',
    read:async(o,qr)=>qr?dynamicCode('pix.example.com/auto','ORBE','TESTE'):revoked?'CANCELADA':'APROVADA',
    issue:async(o,r)=>{debits.push(r.amount_cents);issued++;if(issued===1)throw Error('timeout');},
    bill:async()=>billCanceled?'CANCELADA':bankState,
    receipt:async()=>({endToEndId:'E'+'2'.repeat(31),horario:new Date().toISOString()}),
    cancelBill:async()=>{billCanceled=true;},
    cancel:async()=>{revoked=true;}
  };
  service.recurring=auto;
  const [a,b]=await Promise.all([service.start(owner,input),service.start(owner,input)]);
  assert.equal(a.txid,b.txid);assert.equal(puts,2);assert.equal(a.status,'pending');
  assert.equal(a.tenantId,null);
  await due(a.txid);paid=true;
  await Promise.all([service.check(owner,a.txid),service.reconcile()]);
  const done=await service.check(owner,a.txid);
  assert.equal(done.status,'active');assert.ok(done.tenantId);assert.equal(done.pix,null);
  await assert.rejects(service.start(owner,input),{status:409});
  await db.withTenantContext(owner,done.tenantId,async()=>{
    for(const code of ['fiscal.engine.calculate','payroll.run.read','accounting.journal.read','corporate.case.read']){
      assert.ok((await db.query('SELECT core.has_tenant_permission($1,$2) AS ok',[done.tenantId,code])).rows[0].ok,code);
    }
    assert.equal((await db.query("SELECT core.has_tenant_permission($1,'payroll.run.approve') AS ok",[done.tenantId])).rows[0].ok,false);
    const result=await db.query(`SELECT s.status,i.paid_cents::int AS cents,p.provider_code,p.status AS payment
      FROM saas.subscriptions s JOIN saas.invoices i ON i.subscription_id=s.id AND i.tenant_id=s.tenant_id
      JOIN saas.payment_attempts p ON p.invoice_id=i.id AND p.tenant_id=i.tenant_id WHERE s.tenant_id=$1`,[done.tenantId]);
    assert.deepEqual(result.rows,[{status:'active',cents:9990,provider_code:'inter_pix',payment:'approved'}]);
  });
  assert.equal(a.pix,dynamicCode('pix.example.com/auto','ORBE','TESTE'));
  const {SaasBillingService}=await import('../apps/api/dist/saas/saas-billing.service.js');
  const billing=new SaasBillingService(db);
  await db.withTenantContext(owner,done.tenantId,async()=>{
    const current=await billing.currentSubscription();
    assert.equal(current.launch_cents,9990);
    assert.equal(current.billed_months,1);
    const addon=(await billing.partnerAvailableAddons()).find(a=>a.code==='sieg-hub');
    assert.equal(Number(addon.amount_cents),3990);
    const permits=async()=> (await db.query("SELECT saas.has_feature('integration.sieg') ok")).rows[0].ok;
    assert.equal(await permits(),false);
    await billing.partnerAddAddon(owner,addon.version_id);
    assert.ok(await permits());
    await assert.rejects(billing.partnerAddAddon(owner,addon.version_id),{status:409});
    await billing.partnerRemoveAddon(owner,(await billing.partnerActiveAddons())[0].subscription_addon_id);
    assert.equal(await permits(),false);
  });
  const tick=async()=>{
    await admin(()=>db.query('UPDATE saas.pix_mandates SET next_sync=now() WHERE contract=$1',[a.txid]));
    await Promise.all([service.renewals(),service.renewals()]);
  };
  const get=async()=>admin(async()=>(await db.query(`SELECT m.state,r.state renewal,i.status invoice
    FROM saas.pix_mandates m LEFT JOIN saas.pix_renewals r USING(contract)
    LEFT JOIN saas.invoices i ON i.id=r.invoice_id AND i.tenant_id=r.tenant_id
    WHERE m.contract=$1 ORDER BY r.created_at DESC`,[a.txid])).rows[0]);
  await tick();
  assert.equal((await get()).state,'approved');
  const renew=async()=>{
    await admin(async()=>{
      await db.query("UPDATE saas.pix_mandates SET first_due=current_date WHERE contract=$1",[a.txid]);
      await db.query("UPDATE saas.subscriptions SET current_period_start=now()-interval '1 month',current_period_end=now()-interval '1 second' WHERE tenant_id=$1",[done.tenantId]);
    });
    await billing.runBillingCycle(owner);
    await tick();
  };
  await renew();
  assert.equal(issued,1);
  assert.equal((await get()).renewal,'sending');
  await tick();
  assert.equal((await get()).renewal,'scheduled');
  bankState='CONCLUIDA';
  await tick();await tick();
  assert.deepEqual(await get(),{state:'approved',renewal:'paid',invoice:'paid'});
  assert.equal(issued,1);
  bankState='ATIVA';
  await admin(()=>db.query("UPDATE saas.pix_renewals SET cycle=99,due_date=due_date-interval '1 month' WHERE contract=$1",[a.txid]));
  await renew();
  assert.equal(issued,2);
  await db.withTenantContext(owner,done.tenantId,async()=>{
    assert.equal((await billing.currentSubscription()).pix_state,'approved');
    const list=await billing.partnerInvoices();
    const current=list.find(i=>i.pix_state==='scheduled');
    assert.ok(current);
    await assert.rejects(billing.createCheckout(owner,current.id,'test-payment'),{status:409});
    await billing.stopPix();
  });
  await tick();await tick();
  assert.ok(revoked&&billCanceled);
  assert.deepEqual(await get(),{state:'canceled',renewal:'canceled',invoice:'open'});
  // Isolated copy only. Exercise the subscription trigger and a payer revocation separately.
  await admin(async()=>{
    await db.query("UPDATE saas.pix_mandates SET state='approved',cancel_requested_at=NULL,canceled_at=NULL WHERE contract=$1",[a.txid]);
    await db.query("UPDATE saas.subscriptions SET cancel_at_period_end=true WHERE tenant_id=$1",[done.tenantId]);
  });
  assert.equal((await get()).state,'canceling');
  await tick();
  assert.equal((await get()).state,'canceled');
  await admin(async()=>{
    await db.query("UPDATE saas.subscriptions SET cancel_at_period_end=false WHERE tenant_id=$1",[done.tenantId]);
    await db.query("UPDATE saas.pix_mandates SET state='approved',cancel_requested_at=NULL,canceled_at=NULL WHERE contract=$1",[a.txid]);
  });
  await tick();
  assert.equal((await get()).state,'canceled');
  assert.equal(issued,2);
  // Re-open the mock authorization in this isolated copy only. Advance the due-date fixture to
  // cover both the promotional invoices and the first full-price debit without a real bank.
  revoked=false;billCanceled=false;
  await admin(async()=>{
    await db.query("UPDATE saas.pix_mandates SET state='approved',cancel_requested_at=NULL,canceled_at=NULL WHERE contract=$1",[a.txid]);
    await db.query("UPDATE saas.pix_renewals SET cycle=98,due_date=due_date-interval '2 months' WHERE contract=$1 AND state='canceled'",[a.txid]);
  });
  for(let n=4;n<=7;n++){
    await admin(()=>db.query("UPDATE saas.subscriptions SET current_period_start=now()-interval '1 month',current_period_end=now()-interval '1 second' WHERE tenant_id=$1",[done.tenantId]));
    await billing.runBillingCycle(owner);
    await tick();
    assert.equal((await get()).renewal,'scheduled');
    if(n<7)await admin(()=>db.query("UPDATE saas.pix_renewals SET state='canceled',cycle=$2,due_date=due_date-make_interval(months=>$2) WHERE contract=$1 AND state='scheduled'",[a.txid,n]));
  }
  assert.deepEqual(debits,[9990,9990,9990,9990,9990,14990]);
  const totals=await admin(async()=>(await db.query('SELECT subtotal_cents::int gross,discount_cents::int discount,total_cents::int total FROM saas.invoices WHERE tenant_id=$1 ORDER BY created_at',[done.tenantId])).rows);
  assert.equal(totals.length,7);
  assert.deepEqual(totals.slice(0,6),Array(6).fill({gross:14990,discount:5000,total:9990}));
  assert.deepEqual(totals[6],{gross:14990,discount:0,total:14990});
  const more=['99007701000110','99007702000164','99007703000109'];
  // Local-only double. Nothing is submitted to the Inter API.
  bank.charge=async(o)=>({txid:o.txid,chave:'teste',status:'ATIVA',valor:{original:(o.amount_cents/100).toFixed(2)},
    pixCopiaECola:dynamicCode('pix.example.com/test','ORBE','TESTE'),calendario:{criacao:o.created_at.toISOString(),expiracao:1800}});
  for(const [i,plan] of plans.slice(1).entries()){
    const order=await service.start(owner,{...input,automatic:false,cnpj:more[i],plan:plan.code,cents:plan.cents});
    assert.equal(order.cents,plan.cents);assert.ok(order.pix);
  }
  console.log('Quatro preços e seis agendamentos automáticos confirmados');
  console.log('Primeiras seis faturas e virada para o preço regular OK');
  console.log('Recorrência, cobrança única, retomada, liquidação e cancelamento OK');
  console.log('Pix simulado OK · preços, identidade, devolução, divergências, concorrência, pagamento único, assinatura e acesso.');
}finally{await pool.end();}
