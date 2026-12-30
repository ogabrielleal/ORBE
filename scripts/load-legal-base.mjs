// Registers the official laws and collects their current text as drafts. Nothing is approved here.
// Usage: pnpm --filter @orbe/api build && node scripts/load-legal-base.mjs [--apply] [CODE...]
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {LEGAL_SOURCES} from './lib/legal-sources.mjs';

const root=resolve(import.meta.dirname,'..'),apply=process.argv.includes('--apply');
const only=process.argv.slice(2).filter(a=>!a.startsWith('--'));
const sources=LEGAL_SOURCES.filter(s=>!only.length||only.includes(s.code));
if(!sources.length)throw Error('Nenhuma norma com esse código.');
if(!apply){for(const s of sources)console.log(s.jurisdiction,s.code,'|',s.title);console.log(`${sources.length} normas. Use --apply para cadastrar e coletar os textos.`);process.exit(0);}
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
const {LegalService}=await import('../apps/api/dist/legal/legal.service.js');
const user=process.env.ORBE_AUTOMATION_USER_ID;
if(!user)throw Error('Defina ORBE_AUTOMATION_USER_ID no .env.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4}),db=new TenantDatabaseService(pool),legal=new LegalService(db);
let failed=0;
try{
  for(const s of sources){
    const {rows}=await db.withUserContext(user,()=>db.query(`WITH added AS (INSERT INTO legal.sources(code,title,url,jurisdiction,topics,city) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT DO NOTHING RETURNING id) SELECT id FROM added UNION ALL SELECT id FROM legal.sources WHERE code=$1`,[s.code,s.title,s.url,s.jurisdiction,s.topics,s.city]));
    try{const r=await legal.collect(user,rows[0].id);console.log(r.result.padEnd(8),s.code,r.passages+' trechos');}
    catch(error){failed++;console.log('falhou  ',s.code,error.message);}
  }
}finally{await pool.end();}
console.log(`${sources.length-failed} de ${sources.length} textos coletados. Confira e aprove em Tecnologia > Legislação.`);
if(failed)process.exitCode=1;
