import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import crypto from 'node:crypto';
import {join,resolve} from 'node:path';

// No dump on disk. Only the disposable instance accepts writes.
process.chdir(resolve(import.meta.dirname,'..'));
const id="orbe-qa-"+crypto.randomBytes(6).toString("hex"),pw=crypto.randomBytes(20).toString("hex");
function docker(args,input){
 const res=spawnSync("docker",args,{input,windowsHide:true,maxBuffer:50000000});
 if(res.status!==0)throw Error(args[0]+' failed '+res.stderr.toString().replaceAll(pw,'***').slice(-400));
 return res.stdout;
}
const storage=mkdtempSync(join(tmpdir(),'orbe-qa-'));
const container=docker(["run","-d","--rm","--name",id,"--tmpfs","/var/lib/postgresql:rw,size=384m","-p","127.0.0.1::5432","-e","POSTGRES_PASSWORD="+pw,"-e","POSTGRES_DB=orbe","postgres:19-alpine"]).toString().trim();
if(!/^[0-9a-f]{64}$/.test(container))throw Error('container');
try{
 for(let i=0;i<40;i++){
   if(spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres','-d','orbe'],{windowsHide:true}).status===0)break;
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,500);
 }
 const port=docker(['port',container,'5432/tcp']).toString().trim().match(/^127\.0\.0\.1:(\d+)$/)?.[1];
 if(!port||port==='5432')throw Error('port');
 const sql=['exec','-i',container,'psql','-X','-q','-U','postgres','-d','orbe','-v','ON_ERROR_STOP=1'];
 let roles=docker(['exec','orbe-postgres','pg_dumpall','-U','postgres','--roles-only','--no-role-passwords']).toString().split('\n').filter(line=>!line.match(/^(CREATE|ALTER) ROLE postgres\b/)).join('\n');
 docker(sql,roles+"\nALTER ROLE orbe_app PASSWORD '"+pw+"';\n");
 docker(sql,docker(['exec','orbe-postgres','pg_dump','-U','postgres','-d','orbe','--no-comments']));
 docker(sql,"COMMENT ON DATABASE orbe IS '"+id+"';");
 const env={...process.env,ORBE_SIEG_QA_ID:id,ORBE_DISPOSABLE_DATABASE:'yes',ORBE_AI_TRIAL:process.argv.includes('--real')?'real':'simulated',NODE_ENV:'test',DATABASE_URL:'postgres://orbe_app:'+pw+'@127.0.0.1:'+port+'/orbe'};
 const applied=docker(sql.concat(['-Atc',"SELECT count(*) FROM public.schema_migrations WHERE version='025_launch_and_sieg'"])).toString().trim();
 if(applied==='0')docker(sql,readFileSync('database/migrations/025_launch_and_sieg.sql'));
 const synced=docker(sql.concat(['-Atc',"SELECT count(*) FROM public.schema_migrations WHERE version='026_sieg_sync'"])).toString().trim();
 if(synced==='0')docker(sql,readFileSync('database/migrations/026_sieg_sync.sql'));
 if(docker(sql.concat(['-Atc',"SELECT count(*) FROM public.schema_migrations WHERE version='027_bpo_statement_scope'"])).toString().trim()==='0'){
   docker(sql,readFileSync('database/migrations/027_bpo_statement_scope.sql'));
 }
 if(docker(sql.concat(['-Atc',"SELECT count(*) FROM public.schema_migrations WHERE version='028_product_decisions'"])).toString().trim()==='0'){
   docker(sql,readFileSync('database/migrations/028_product_decisions.sql'));
 }
 for(const version of ['029_monitoring','030_legal_base','031_ai_calls','032_legal_search','033_legal_city','034_client_portal','035_portal_mail','036_portal_team_mail','037_portal_team_sectors'])
   if(docker(sql.concat(['-Atc',"SELECT count(*) FROM public.schema_migrations WHERE version='"+version+"'"])).toString().trim()==='0')
     docker(sql,readFileSync('database/migrations/'+version+'.sql'));
 const access=process.argv.includes('--access'),memory=process.argv.includes('--memory')||process.argv.includes('--setup')||process.argv.includes('--admin')||process.argv.includes('--close')||process.argv.includes('--outside')||process.argv.includes('--bahia')||process.argv.includes('--rag')||process.argv.includes('--ai')||process.argv.includes('--reliability')||process.argv.includes('--portal');
 // The SIEG flows need the two control companies. Install them only in this copy when the local database does not have them.
 const controls=docker(sql.concat(['-Atc',"SELECT count(*) FROM core.establishments WHERE cnpj IN ('99002601000109','99002602000145')"])).toString().trim();
 if(controls==='0'&&!access&&!memory&&!process.argv.includes('--launch')){
   const seed=spawnSync(process.execPath,['scripts/seed-2026.mjs'],{env:{...env,ORBE_DOCUMENT_STORAGE_PATH:storage},windowsHide:true,encoding:'utf8',timeout:120000});
   if(seed.status!==0)throw Error('seed-2026 '+seed.stderr.replaceAll(pw,'***').slice(0,1200));
   console.log('Empresas de controle instaladas no banco temporário');
 }
 // Only in this copy: the reviewer becomes a coordinator of the fiscal department.
 if(process.argv.includes('--setup'))docker(sql,`WITH u AS (SELECT id FROM core.users WHERE email='revisor@orbe.local'), gone AS (
   DELETE FROM core.membership_roles WHERE user_id IN (SELECT id FROM u) AND department_code<>'FISCAL')
   INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code)
   SELECT '00000000-0000-4000-8000-000000000001',u.id,r.id,'FISCAL' FROM u,core.roles r WHERE r.code='orbe-coordinator';`);
 if(process.argv.includes('--outside'))docker(sql,readFileSync('scripts/test/outside-close-fixtures.sql'));
 if(process.argv.includes('--bahia')){
   // Installs the companies only when the local database does not have them yet.
   const seed=spawnSync(process.execPath,['scripts/seed-bahia.mjs','--apply'],{env:{...env,ORBE_DOCUMENT_STORAGE_PATH:storage},windowsHide:true,encoding:'utf8',timeout:120000});
   console.log(seed.stdout);
   if(seed.status!==0)throw Error('seed-bahia '+seed.stderr.replaceAll(pw,'***').slice(0,1200));
 }
 if(access){
   docker(sql,readFileSync('scripts/test/access-fixtures.sql'));
 }
 for(const name of (access?['check-access-load']:process.argv.includes('--sync')?['check-sieg-sync']:process.argv.includes('--memory')?['check-product-memory']:process.argv.includes('--setup')?['check-company-setup']:process.argv.includes('--admin')?['check-admin-lists']:process.argv.includes('--close')?['check-month-close']:process.argv.includes('--outside')?['check-outside-close']:process.argv.includes('--bahia')?['check-bahia-close']:process.argv.includes('--reliability')?['check-reliability']:process.argv.includes('--portal')?['check-portal']:process.argv.includes('--rag')?['check-rag']:process.argv.includes('--ai')?['trial-ai']:process.argv.includes('--launch')?['check-sieg-oauth','check-pix']:['check-sieg-flow'])){

 const r=spawnSync(process.execPath,['scripts/'+name+'.mjs'],{env,windowsHide:true,encoding:'utf8',timeout:220000});
 console.log(name,r.status,r.stdout.slice(access?-3200:-1400));
 if(r.status!==0){console.log(r.stderr.replaceAll(pw,'***').slice(0,1450));process.exitCode=1}
 }
}finally{rmSync(storage,{recursive:true,force:true});docker(['stop','-t','2',container]);console.log('Banco temporário removido')}
