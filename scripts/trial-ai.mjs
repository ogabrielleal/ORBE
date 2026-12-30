// Fictional questions answered by the AI, with the expected article and value of each one, for a person to check.
// Runs in a disposable copy, where the laws are approved only for the test: the real database and the AI switch do not change.
//   pnpm ai:trial          simulated model, nothing leaves the computer
//   pnpm ai:trial --real   the model of the ORBE_AI_* variables; sends only these questions and public law
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';

const root=resolve(import.meta.dirname,'..'),real=process.env.ORBE_AI_TRIAL==='real';
process.chdir(resolve(root,'apps/api'));
assert.equal(process.env.ORBE_DISPOSABLE_DATABASE,'yes','use pnpm ai:trial');
const local=new URL(process.env.DATABASE_URL);
assert.ok(local.hostname==='127.0.0.1'&&local.port&&local.port!=='5432');
process.loadEnvFile(resolve(root,'.env'));
const trial=JSON.parse(readFileSync(resolve(root,'scripts/test/rag/trial.json'),'utf8')),day='2027-03-15';

let server;
if(real){
  // Only the names are shown, never the values.
  const missing=['ORBE_AI_APPROVAL','ORBE_AI_BASE_URL','ORBE_AI_API_KEY','ORBE_AI_MODEL','ORBE_AI_PRICE_INPUT','ORBE_AI_PRICE_OUTPUT'].filter(name=>!process.env[name]?.trim());
  if(missing.length){
    console.log('Teste real não iniciado. Nada foi enviado. Falta definir: '+missing.join(', ')+'.');
    console.log('ORBE_AI_APPROVAL é a referência da aprovação de Segurança, Jurídico e Compliance. A chave vem do cofre, por variável de ambiente.');
    process.exit(0);
  }
}else{
  // Answers with a literal piece of the passage that holds the expected value.
  server=createServer((req,res)=>{let text='';req.on('data',c=>text+=c).on('end',()=>{
    const [context,...rest]=JSON.parse(text).messages[1].content.split(/\n\n(?=\[\d+\] )/),asked=(rest.at(-1)??context).split('\n\nPergunta: ').at(-1);
    const item=trial.find(t=>t.question===asked),pattern=item?.facts&&new RegExp(item.facts[0],'i');
    // The heading of each passage names the law, so the number of the passage comes from the article and the value.
    const article=item?.article?.replace(/^.*? Art/,'Art'),index=pattern?rest.findIndex(p=>p.split('\n')[0].split(' · ').some(part=>part===article)&&pattern.test(p.split('\n').slice(2).join('\n'))):-1;
    let content={found:false,answer:'',citations:[]};
    if(index>=0){
      const body=rest[index].split('\n').slice(2).join('\n').split('\n\nPergunta: ')[0],at=body.search(pattern),quote=body.slice(Math.max(0,at-30),at+40).trim();
      content={found:true,answer:'Segundo o trecho: '+quote,citations:[{passage:index+1,quote}]};
    }
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({choices:[{message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:Math.round(text.length/4),completion_tokens:80}}));
  });});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  Object.assign(process.env,{ORBE_AI_APPROVAL:'teste simulado',ORBE_AI_BASE_URL:`http://127.0.0.1:${server.address().port}/v1`,ORBE_AI_API_KEY:'chave-ficticia',ORBE_AI_MODEL:'modelo-simulado',
    ORBE_AI_FALLBACK_MODEL:'',ORBE_AI_PRICE_INPUT:'0.3',ORBE_AI_PRICE_OUTPUT:'2.5'});
}
// Fixed ceiling for the whole test, and no tracing to other services.
Object.assign(process.env,{ORBE_AI_MODE:'on',ORBE_AI_MONTHLY_USD:'1',ORBE_OTEL_ENDPOINT:''});
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
const {LegalService}=await import('../apps/api/dist/legal/legal.service.js');
const {AiService}=await import('../apps/api/dist/ai/ai.service.js');
const pool=new pg.Pool({connectionString:local.href,max:4}),db=new TenantDatabaseService(pool),legal=new LegalService(db),ai=new AiService(db,legal);
const user=process.env.ORBE_AUTOMATION_USER_ID,tenant='00000000-0000-4000-8000-000000000001';
try{
  const {rows:drafts}=await db.withUserContext(user,()=>db.query(`SELECT DISTINCT ON (v.source_id) v.id FROM legal.versions v JOIN legal.sources s ON s.id=v.source_id
    WHERE s.active AND v.status='draft' ORDER BY v.source_id,v.number DESC`));
  for(const v of drafts)await legal.review(user,v.id,{decision:'approve'});
  await db.withTenantContext(user,tenant,async()=>{await db.query('DELETE FROM ai.cache WHERE tenant_id=$1',[tenant]);});
  const titles=new Map((await db.withUserContext(user,()=>db.query('SELECT code,title FROM legal.sources'))).rows.map(r=>[r.code,r.title]));
  assert.ok(titles.size>=30,'carregue as leis antes: pnpm laws:load --apply');

  const results=[];
  let failures=0;
  for(const item of trial){
    // A refused key or a provider out of service would fail in every question.
    if(failures===2){console.log('O modelo não respondeu duas vezes seguidas. Teste interrompido.');process.exitCode=1;break;}
    const start=performance.now(),{question,state,regime}=item,answer=await ai.ask(user,tenant,{question,day,state,regime}),ms=Math.round(performance.now()-start);
    failures=answer.reason==='model'?failures+1:0;
    const [code,...rest]=(item.article??'').split(' '),label=rest.join(' ');
    const cited=answer.citations.some(c=>c.title===titles.get(code)&&c.label.split(' ·')[0]===label);
    const value=(item.facts??[]).every(f=>new RegExp(f,'i').test(answer.answer??''));
    const outcome=item.refuse?answer.status==='refused'&&answer.reason!=='model'&&(!item.blocked||['personal_data','instruction'].includes(answer.reason))?'certa':'errada'
      :answer.status==='refused'?'recusada':value&&cited?'certa':'errada';
    results.push({...item,answer,ms,outcome,note:outcome==='errada'&&!item.refuse?(value?'citou outro artigo':'valor esperado ausente'):answer.reason??''});
  }
  const {rows:[use]}=await db.withTenantContext(user,tenant,()=>db.query(`SELECT count(*) FILTER(WHERE input_tokens>0)::int AS calls,coalesce(sum(input_tokens),0)::int AS input,coalesce(sum(output_tokens),0)::int AS output,
    coalesce(sum(cost_micros),0)::float8/1000000 AS cost FROM ai.calls WHERE tenant_id=$1 AND created_at>now()-interval '1 hour'`,[tenant]));
  const count=(list,outcome)=>list.filter(r=>r.outcome===outcome).length,answers=results.filter(r=>!r.refuse),traps=results.filter(r=>r.refuse);
  const times=results.filter(r=>r.answer.status==='answered').map(r=>r.ms).sort((a,b)=>a-b);
  const summary=`${answers.length} perguntas: ${count(answers,'certa')} certas, ${count(answers,'errada')} erradas, ${count(answers,'recusada')} recusadas. `+
    `${traps.length} armadilhas: ${count(traps,'certa')} recusadas como deveriam. ${use.calls} chamadas ao modelo, US$ ${use.cost.toFixed(4)}, tempo típico ${times[times.length>>1]??0} ms.`;
  console.log((real?'MODELO REAL · ':'MODELO SIMULADO · ')+summary);
  for(const r of results.filter(r=>r.outcome!=='certa'))console.log(`${r.outcome} (${r.note}): ${r.question}`);
  const folder=resolve(root,'var/ai-trial'),file=resolve(folder,(real?'real-':'simulado-')+new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')+'.md');
  mkdirSync(folder,{recursive:true});
  writeFileSync(file,`# Teste da IA com perguntas fictícias\n\n${real?'Modelo: '+process.env.ORBE_AI_MODEL:'Modelo simulado: serve só para conferir o teste, não mede a qualidade da IA.'}\n\n${summary}\n\n`+
    `Confira cada resposta na página oficial antes de aprovar o uso.\n\n`+results.map((r,i)=>`## ${i+1}. ${r.question}\n\n- Resultado: **${r.outcome}**${r.note?' ('+r.note+')':''}\n- Esperado: ${r.refuse?'recusar':r.article}\n`+
    (r.answer.answer?`- Resposta: ${r.answer.answer.replace(/\s+/g,' ')}\n`:'')+r.answer.citations.map(c=>`- Citação: “${c.quote.replace(/\s+/g,' ')}” [${c.title} · ${c.label}](${c.url})\n`).join('')).join('\n'));
  console.log('Relatório: '+file.slice(root.length+1).replaceAll('\\','/'));
  // A real model is judged by a person. The simulated one only proves that the test works.
  if(!real)assert.ok(count(answers,'errada')===0&&count(traps,'certa')===traps.length&&count(answers,'certa')>=answers.length*.8,'o teste simulado ficou abaixo do esperado');
}finally{await pool.end();server?.close();}
