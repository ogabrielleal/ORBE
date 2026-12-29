import {randomBytes} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';

const root=resolve(import.meta.dirname,'..');
const url=new URL(process.env.DATABASE_URL);
assert.ok(process.env.ORBE_DISPOSABLE_DATABASE==='yes'&&process.env.NODE_ENV==='test'&&url.hostname==='127.0.0.1'&&url.port&&url.port!=='5432');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const pool=new pg.Pool({connectionString:url.href});
const dir=await mkdtemp(join(tmpdir(),'orbe-qa-oauth-'));
try{
  assert.match(process.env.ORBE_SIEG_QA_ID,/^orbe-qa-[a-f0-9]{12}$/);
  assert.equal((await pool.query("SELECT shobj_description(oid,'pg_database') AS tag FROM pg_database WHERE datname=current_database()")).rows[0].tag,process.env.ORBE_SIEG_QA_ID);
  const redirectUri='http://localhost:3000/sieg-callback.html';
  delete process.env.ORBE_SIEG_CONFIG_FILE;
  process.env.ORBE_SIEG_PARTNER_FILE=join(dir,'partner.json');
  await writeFile(process.env.ORBE_SIEG_PARTNER_FILE,JSON.stringify({clientId:'demo',secretKey:'demo-secret',redirectUri,encryptionKey:randomBytes(32).toString('base64')}));
  let state='',grants=0,refreshes=0,revokes=0,downloads=0;
  globalThis.fetch=async (url,o)=>{
    const path=String(url).replace('https://api.sieg.com/api/v1/','');
    const headers=new Headers(o.headers),data=o.body?JSON.parse(o.body):null;
    assert.equal(o.method,'POST');assert.equal(o.redirect,'error');
    if(path==='baixar-xmls'){
      assert.equal(headers.get('Authorization'),'Bearer partner-jwt');
      assert.equal(headers.get('X-OAuth-Token'),'new-private-token');
      assert.ok(!headers.has('X-API-Key')&&!headers.has('X-Secret-Key'));
      downloads++;return Response.json([]);
    }
    assert.equal(headers.get('X-Client-Id'),'demo');assert.equal(headers.get('X-Secret-Key'),'demo-secret');
    if(path==='create-jwt')return Response.json({Data:{Token:'partner-jwt'}});
    if(path==='oauth/generate-token'){
      assert.deepEqual(data,{State:state,AccessToken:'temporary',RedirectUri:redirectUri});
      grants++;return Response.json({IsSuccess:true,Data:{Token:'initial-private-token'}});
    }
    if(path==='oauth/refresh'){
      assert.deepEqual(data,{Token:'initial-private-token'});refreshes++;return Response.json({Data:'new-private-token'});
    }
    if(path==='oauth/revoke'){
      assert.deepEqual(data,{Token:'new-private-token'});revokes++;return new Response(null,{status:204});
    }
    throw Error('Unsupported mock endpoint');
  };
  const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
  const {SiegOAuth}=await import('../apps/api/dist/production/sieg-oauth.js');
  const {SiegController}=await import('../apps/api/dist/production/sieg.js');
  const db=new TenantDatabaseService(pool),oauth=new SiegOAuth(db),controller=new SiegController(db,oauth);
  const tenant='00000000-0000-4000-8000-000000000001',actor=process.env.ORBE_AUTOMATION_USER_ID;
  const admin=fn=>db.withUserContext(actor,fn);
  const {manager,other,ids}=await db.withTenantContext(actor,tenant,async()=>{
    const users=(await db.query("SELECT DISTINCT mr.user_id,r.code FROM core.membership_roles mr JOIN core.roles r ON r.id=mr.role_id WHERE tenant_id=$1",[tenant])).rows;
    const ids=(await db.query("SELECT id FROM core.establishments WHERE tenant_id=$1 AND status='active' ORDER BY id LIMIT 2",[tenant])).rows.map(x=>x.id);
    return {manager:users.find(r=>r.code==='partner-admin').user_id,other:users.find(r=>r.code==='orbe-coordinator').user_id,ids};
  });
  const run=fn=>db.withTenantContext(manager,tenant,fn);
  const [id,second]=ids;
  const begin=()=>run(()=>controller.authorize('begin',{establishmentId:id}));
  await assert.rejects(db.withTenantContext(other,tenant,()=>oauth.begin(id)),{status:403});
  const auth=new URL((await begin()).url);
  assert.equal(auth.origin,'https://app.sieg.com');assert.equal(auth.searchParams.get('accessLevel'),'read');
  state=auth.searchParams.get('state');
  const redeem=(establishmentId=id)=>run(()=>controller.authorize('complete',{establishmentId,state,temporary:'temporary'}));
  await assert.rejects(redeem(second),{status:409});
  await run(()=>db.query("UPDATE integration.sieg_connections SET state_until=now()-interval '1 minute' WHERE establishment_id=$1",[id]));
  await assert.rejects(redeem(),{status:409});
  state=new URL((await begin()).url).searchParams.get('state');
  await redeem();
  await assert.rejects(redeem(),{status:409});
  const status=await run(()=>controller.status(id));
  assert.ok(status.configured&&status.partner.valid&&!JSON.stringify(status).includes('private-token'));
  assert.equal((await run(()=>controller.status(second))).configured,false);
  const ciphertext=await run(async()=>(await db.query("UPDATE integration.sieg_connections SET refresh_at=now() WHERE establishment_id=$1 RETURNING encrypted_token",[id])).rows[0].encrypted_token);
  assert.ok(ciphertext&&!ciphertext.includes('private-token'));
  await Promise.all([oauth.refresh(),oauth.refresh()]);
  assert.equal(refreshes,1);
  await run(()=>controller.batch({establishmentId:id,competence:'2026-09',model:'NFE',direction:'SAIDA',skip:0}));
  await run(()=>controller.authorize('disconnect',{establishmentId:id}));
  assert.equal((await run(()=>controller.status(id))).configured,false);
  assert.deepEqual([grants,refreshes,downloads,revokes],[1,1,1,1]);
  console.log('SIEG parceiro simulado OK · consentimento, permissão, expiração, isolamento, uso único, armazenamento, renovação concorrente, download e revogação');
}finally{await pool.end();await rm(dir,{recursive:true,force:true});}
