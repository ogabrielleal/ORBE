import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import crypto from 'node:crypto';
import {resolve} from 'node:path';

// No dump on disk. Only the disposable instance accepts writes.
process.chdir(resolve(import.meta.dirname,'..'));
const id="orbe-qa-"+crypto.randomBytes(6).toString("hex"),pw=crypto.randomBytes(20).toString("hex");
function docker(args,input){
 const res=spawnSync("docker",args,{input,windowsHide:true,maxBuffer:50000000});
 if(res.status!==0)throw Error(args[0]+' failed '+res.stderr.toString().replaceAll(pw,'***').slice(-400));
 return res.stdout;
}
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
 const env={...process.env,ORBE_SIEG_QA_ID:id,ORBE_DISPOSABLE_DATABASE:'yes',NODE_ENV:'test',DATABASE_URL:'postgres://orbe_app:'+pw+'@127.0.0.1:'+port+'/orbe'};
 const applied=docker(sql.concat(['-Atc',"SELECT count(*) FROM public.schema_migrations WHERE version='025_launch_and_sieg'"])).toString().trim();
 if(applied==='0')docker(sql,readFileSync('database/migrations/025_launch_and_sieg.sql'));
 const synced=docker(sql.concat(['-Atc',"SELECT count(*) FROM public.schema_migrations WHERE version='026_sieg_sync'"])).toString().trim();
 if(synced==='0')docker(sql,readFileSync('database/migrations/026_sieg_sync.sql'));
 if(docker(sql.concat(['-Atc',"SELECT count(*) FROM public.schema_migrations WHERE version='027_bpo_statement_scope'"])).toString().trim()==='0'){
   docker(sql,readFileSync('database/migrations/027_bpo_statement_scope.sql'));
 }
 const access=process.argv.includes('--access');
 if(access){
   docker(sql,readFileSync('scripts/test/access-fixtures.sql'));
 }
 for(const name of (access?['check-access-load']:process.argv.includes('--sync')?['check-sieg-sync']:process.argv.includes('--launch')?['check-sieg-oauth','check-pix']:['check-sieg-flow'])){

 const r=spawnSync(process.execPath,['scripts/'+name+'.mjs'],{env,windowsHide:true,encoding:'utf8',timeout:220000});
 console.log(name,r.status,r.stdout.slice(access?-3200:-1400));
 if(r.status!==0){console.log(r.stderr.replaceAll(pw,'***').slice(0,1450));process.exitCode=1}
 }
}finally{docker(['stop','-t','2',container]);console.log('Banco temporário removido')}
