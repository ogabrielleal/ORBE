// Money, simultaneous requests and stored files against a disposable copy of the local database.
// Run with: node scripts/check-sieg-disposable.mjs --reliability
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
assert.equal(process.env.ORBE_DISPOSABLE_DATABASE,'yes');
const local=new URL(process.env.DATABASE_URL);
assert.ok(local.hostname==='127.0.0.1'&&local.port&&local.port!=='5432'&&local.pathname==='/orbe');
// Never the real one: every request to the provider is answered below, by this file.
process.env.ORBE_MERCADO_PAGO_ACCESS_TOKEN='valor-ficticio-para-teste-local';
process.loadEnvFile(resolve(root,'.env'));
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const load=path=>import('../apps/api/dist/'+path+'.js');
const {TenantDatabaseService}=await load('database/tenant-database.service');
const {SaasBillingService}=await load('saas/saas-billing.service');
const {BpoFinanceService}=await load('expansion/bpo-finance.service');
const {ProductionService}=await load('production/production.service');
const types=new pg.TypeOverrides();types.setTypeParser(pg.types.builtins.DATE,'text',value=>value);
const db=new TenantDatabaseService(new pg.Pool({connectionString:local.href,types}));
const user=process.env.ORBE_AUTOMATION_USER_ID,tenant='00000000-0000-4000-8000-000000000001';
const office=work=>db.withTenantContext(user,tenant,work),admin=work=>db.withUserContext(user,work);
const one=async(sql,args=[])=>{const {rows}=await db.query(sql,args);assert.equal(rows.length,1,sql);return rows[0];};

async function payments(){
  const billing=new SaasBillingService(db);
  const {invoice,attempt}=await admin(async()=>{
    const s=await one('SELECT tenant_id,id FROM saas.subscriptions LIMIT 1');
    const i=await one(`INSERT INTO saas.invoices(tenant_id,subscription_id,invoice_number,period_start,period_end,due_date,subtotal_cents,total_cents)
      VALUES($1,$2,'TESTE-1','2031-01-01','2031-02-01','2031-01-10',30000,30000) RETURNING id`,[s.tenant_id,s.id]);
    const a=await one(`INSERT INTO saas.payment_attempts(tenant_id,invoice_id,provider_code,amount_cents,idempotency_key)
      VALUES($1,$2,'mercado_pago',10000,'teste-1') RETURNING id`,[s.tenant_id,i.id]);
    return {invoice:i.id,attempt:a.id};
  });
  const provider=new Map([['11','rejected'],['22','approved'],['33','approved']]);let online=true;
  const network=globalThis.fetch;
  globalThis.fetch=async url=>{
    const target=new URL(url);assert.equal(target.host,'api.mercadopago.com');
    if(!online)throw Error('offline');
    const id=target.pathname.split('/').at(-1);
    return Response.json({id,status:provider.get(id),external_reference:attempt,transaction_amount:100});
  };
  const notify=(dataId,eventId)=>billing.handleMercadoPagoWebhook({dataId,eventId,signatureValid:true,rawBody:Buffer.from(dataId),payload:{type:'payment'}});
  const state=()=>admin(async()=>{
    const row=await one('SELECT a.status,a.provider_payment_id AS payment,i.paid_cents::int AS paid FROM saas.payment_attempts a JOIN saas.invoices i ON i.id=a.invoice_id WHERE a.id=$1 AND i.id=$2',[attempt,invoice]);
    return [row.status,row.payment,row.paid];
  });
  const event=id=>admin(async()=>(await one('SELECT status FROM saas.webhook_events WHERE provider_event_id=$1',[id])).status);
  try{
    await notify('11','e1');assert.deepEqual(await state(),['pending',null,0]);
    online=false;await assert.rejects(notify('22','e2'));assert.equal(await event('e2'),'failed');
    online=true;await notify('22','e2');assert.deepEqual(await state(),['approved','22',10000]);assert.equal(await event('e2'),'processed');
    assert.equal((await notify('22','e3')).duplicate,true);assert.deepEqual(await state(),['approved','22',10000]);
    await assert.rejects(notify('33','e4'),error=>error.status===409);assert.equal(await event('e4'),'failed');
    assert.deepEqual(await state(),['approved','22',10000]);
  }finally{globalThis.fetch=network;}
  console.log('Pagamentos OK: cartão recusado não trava a cobrança, nada é creditado duas vezes e a falha fica registrada');
}

async function batches(){
  const bpo=new BpoFinanceService(db),reviewer=await office(async()=>(await one('SELECT id FROM core.users WHERE id<>$1 ORDER BY email LIMIT 1',[user])).id);
  const company=await office(async()=>(await one("SELECT id FROM core.establishments WHERE tenant_id=$1 AND status='active' ORDER BY id LIMIT 1",[tenant])).id);
  const prepare=()=>office(async()=>{
    const bill=await bpo.createPayable(user,{establishmentId:company,payeeName:'Fornecedor fictício',description:'Teste',categoryCode:'services',dueDate:'2031-01-10',amountCents:'10000'});
    await bpo.approvePayable(reviewer,bill.id);
    return {bill:bill.id,batch:(await bpo.createPaymentBatch(user,{establishmentId:company,payableIds:[bill.id]})).id};
  });
  const partial=id=>office(()=>db.query("UPDATE expansion.bpo_payables SET amount_paid_cents=3000,status=CASE WHEN status='approved' THEN 'partially_paid' ELSE status END WHERE tenant_id=$1 AND id=$2",[tenant,id]));
  const changed=error=>error.status===409&&/saldo/.test(error.message);
  const first=await prepare();await partial(first.bill);
  await assert.rejects(office(()=>bpo.approvePaymentBatch(reviewer,first.batch)),changed);
  const second=await prepare();
  await office(()=>bpo.approvePaymentBatch(reviewer,second.batch));
  assert.match((await office(()=>bpo.exportPaymentBatch(user,second.batch))).csv,/;10000$/);
  await partial(second.bill);
  await assert.rejects(office(()=>bpo.exportPaymentBatch(user,second.batch)),changed);
  console.log('Lotes de pagamento OK: valor desatualizado não é aprovado nem exportado');
}

async function requests(){
  const files=new Map();
  const storage={driver:'local',put:async(_,extension,bytes)=>{const key=randomUUID()+extension;files.set(key,bytes);return key;},get:async key=>files.get(key),delete:async key=>{files.delete(key);}};
  const production=new ProductionService(db,storage,{assertClean:async()=>{}});
  const company=await office(async()=>(await one("SELECT id FROM core.establishments WHERE tenant_id=$1 AND status='active' ORDER BY id LIMIT 1",[tenant])).id);
  const input={establishmentId:company,departmentCode:'GENERAL',serviceCode:'GENERAL',subject:'Pedido fictício',idempotencyKey:'teste-'+randomUUID()};
  const replies=await Promise.all(Array.from({length:4},()=>office(()=>production.createIntake(user,input))));
  assert.equal(new Set(replies.map(r=>r.id)).size,1);
  assert.equal(replies.filter(r=>!r.idempotent).length,1);
  const upload=()=>production.uploadDocument(user,{fileName:'teste.xml',mediaType:'application/xml',base64:Buffer.from('<teste/>').toString('base64'),departmentCode:'GENERAL'});
  await assert.rejects(office(async()=>{await upload();assert.equal(files.size,1);throw Error('falha depois do envio');}),/falha depois/);
  assert.equal(files.size,0);
  console.log('Pedidos simultâneos OK: quatro envios iguais criam um só; arquivo de operação desfeita é removido');
}
try{await payments();await batches();await requests();console.log('Confiabilidade OK.');}
finally{await db.onModuleDestroy();}
