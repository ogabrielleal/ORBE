// Same questions of the automated test, over the laws loaded in the local database. Only reads.
// Usage: pnpm --filter @orbe/api build && node scripts/evaluate-legal-search.mjs
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {evaluate} from './lib/rag-eval.mjs';

const root=resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
const {LegalService,supported}=await import('../apps/api/dist/legal/legal.service.js');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:2}),db=new TenantDatabaseService(pool),legal=new LegalService(db);
try{
  // The reserved questions were not used to choose the weights: they show the quality to expect from new questions.
  for(const [name,file] of [['Perguntas de ajuste','golden'],['Perguntas reservadas','reserved']]){
  const golden=JSON.parse(readFileSync(resolve(root,'scripts/test/rag/'+file+'.json'),'utf8')),times=[];
  const {report,ok,misses}=await evaluate(golden,async(question,state)=>{
    const start=performance.now();
    const found=await db.withUserContext(process.env.ORBE_AUTOMATION_USER_ID,()=>legal.search(question,{day:'2027-03-15',state,limit:8}));
    times.push(performance.now()-start);
    return found.filter(supported).slice(0,6);
  });
  times.sort((a,b)=>a-b);
  console.log(name,JSON.stringify({...report,medianaMs:Math.round(times[times.length>>1]),maiorMs:Math.round(times.at(-1))}));
  if(misses.length)console.log('Fora do esperado:\n'+misses.join('\n'));
  if(!ok&&file==='golden')process.exitCode=1;
  }
}finally{await pool.end();}
