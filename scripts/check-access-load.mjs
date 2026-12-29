import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const require = createRequire(new URL('../apps/api/package.json',import.meta.url));
const {Pool} = require('pg');
const {Reflector} = require('@nestjs/core');
const {defer,lastValueFrom,of} = require('rxjs');
process.chdir(fileURLToPath(new URL('../apps/api/',import.meta.url)));
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.ORBE_DISPOSABLE_DATABASE,'yes');
assert.match(process.env.ORBE_SIEG_QA_ID??'',/^orbe-qa-[a-f0-9]{12}$/);
const url=new URL(process.env.DATABASE_URL);
assert.ok(url.hostname==='127.0.0.1' && url.port && url.port!=='5432' && url.pathname==='/orbe' && url.username==='orbe_app');
const pool=new Pool({connectionString:url.href,max:12,connectionTimeoutMillis:5000});
try {
  const marker=await pool.query("SELECT shobj_description(oid,'pg_database') AS tag FROM pg_database WHERE datname=current_database()");
  assert.equal(marker.rows[0].tag,process.env.ORBE_SIEG_QA_ID);
  const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
  const {TenantContextInterceptor}=await import('../apps/api/dist/common/interceptors/tenant-context.interceptor.js');
  const {BpoFinanceService}=await import('../apps/api/dist/expansion/bpo-finance.service.js');
  const {BpoFinanceController}=await import('../apps/api/dist/expansion/bpo-finance.controller.js');
  const db=new TenantDatabaseService(pool);
  const interceptor=new TenantContextInterceptor(new Reflector(),db);
  const service=new BpoFinanceService(db), ctrl=new BpoFinanceController(service);
  const tenant='00000000-0000-4000-8000-000000000001';
  const user=n=>'d0000000-0000-4000-8000-00000000000'+n;
  function invoke(cls,method,n,office,work){
    const request={user:{id:user(n)},headers:{'x-tenant-id':office}};
    const context={getClass:()=>cls,getHandler:()=>cls.prototype[method],switchToHttp:()=>({getRequest:()=>request})};
    return lastValueFrom(interceptor.intercept(context,{handle:()=>defer(work)}));
  }
  const firms=await db.withTenantContext(user(1),tenant,async()=>(
    await db.query("SELECT id FROM core.establishments WHERE tenant_id=$1 AND status='active' ORDER BY id LIMIT 2",[tenant])
  ).rows.map(r=>r.id));
  assert.equal(firms.length,2);
  const expected=await db.withTenantContext(user(1),tenant,async()=>{
    const result=[];
    for(const id of firms){
      const {rows:[row]}=await db.query(`SELECT count(*)::int AS n,sum(amount_cents-amount_paid_cents)::text AS balance
        FROM expansion.bpo_payables WHERE tenant_id=$1 AND establishment_id=$2 AND status NOT IN ('paid','cancelled','rejected')`,[tenant,id]);
      assert.ok(row.n>=1000);
      result.push(row);
    }
    return result;
  });
  assert.notEqual(expected[0].balance,expected[1].balance);
  async function run(i){
    const j=i%2;
    const result=await invoke(BpoFinanceController,'dashboard',1,tenant,()=>ctrl.dashboard(firms[j]));
    assert.equal(result.openPayables,expected[j].n);
    assert.equal(result.payableBalanceCents,expected[j].balance);
  }
  const {checkRoutePolicies}=await import('./lib/route-checks.mjs');
  await checkRoutePolicies({db,user,tenant,interceptor});
  await run(0);
  await run(1);
  for(const concurrency of [1,10,30]){
    const samples=[];
    await Promise.all(Array.from({length:concurrency},(_,i)=>run(i)));
    const start=performance.now();
    for(let round=0;round<3;round++){
      let ticket=0;
      await Promise.all(Array.from({length:concurrency},async()=>{
        while(ticket<30){
          const t=performance.now();
          await run(ticket++);
          samples.push(performance.now()-t);
        }
      }));
    }
    const elapsed=performance.now()-start;
    samples.sort((a,b)=>a-b);
    const percentile=p=>Number(samples[Math.ceil(samples.length*p)-1].toFixed(2));
    console.log(JSON.stringify({concurrency,n:samples.length,p50:percentile(.5),p95:percentile(.95),perSecond:+(samples.length*1000/elapsed).toFixed(1)}));
  }
  const {checkIsolation}=await import('./lib/access-isolation.mjs');
  await checkIsolation({db,service,ctrl,tenant,firms,user,invoke});
} finally {await pool.end()}
