// The whole client portal against a disposable copy of the local database: first of all, one company never reaches another.
// Run with: node scripts/check-sieg-disposable.mjs --portal
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
assert.equal(process.env.ORBE_DISPOSABLE_DATABASE,'yes');
const local=new URL(process.env.DATABASE_URL);
assert.ok(local.hostname==='127.0.0.1'&&local.port&&local.port!=='5432'&&local.pathname==='/orbe');
const storage=mkdtempSync(join(tmpdir(),'orbe-portal-'));
Object.assign(process.env,{ORBE_PROCESS_ROLE:'api',ORBE_AI_MODE:'off',ORBE_DOCUMENT_STORAGE_DRIVER:'local',ORBE_DOCUMENT_STORAGE_PATH:storage,ORBE_ANTIVIRUS_MODE:'disabled'});
process.loadEnvFile(resolve(root,'.env'));
const need=createRequire(new URL('../apps/api/package.json',import.meta.url));
need('reflect-metadata');
const {NestFactory}=need('@nestjs/core');
const load=path=>import('../apps/api/dist/'+path+'.js');
const {AppModule}=await load('app.module');
const app=await NestFactory.createApplicationContext(AppModule,{logger:['error']});
const get=async(path,name)=>app.get((await load(path))[name],{strict:false});
const db=await get('database/tenant-database.service','TenantDatabaseService'),identity=await get('identity/identity.service','IdentityService'),acceptance=await get('admin/invitation-acceptance.service','InvitationAcceptanceService');
const portal=await get('portal/portal.service','PortalService'),requests=await get('portal/portal-requests.service','PortalRequestsService'),office=await get('portal/portal-office.service','PortalOfficeService'),reporter=await get('portal/portal-reports.service','PortalReportsService');
const mail=await get('portal/portal-mail.service','PortalMailService'),postman=await get('technology/notification-worker.service','NotificationWorkerService'),{env}=await load('config/env'),{zipSync,strToU8}=need('fflate');
const engines=await get('engines/engines.service','EnginesService'),production=await get('production/production.service','ProductionService');
const {CandidateController}=await load('portal/portal.controllers'),candidate=app.get(CandidateController,{strict:false});
const {addDays}=await load('portal/rules/common');
const tenant='00000000-0000-4000-8000-000000000001',staff=process.env.ORBE_AUTOMATION_USER_ID;
const as=(user,work,permission='portal.client.use')=>db.withTenantContext(user,tenant,work,{permissions:permission?[permission]:[],features:['portal.access']});
const boss=work=>as(staff,work,'portal.client.manage');
const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
const status=code=>error=>{assert.equal(error.status,code,error.message);return true;};
const b64=text=>Buffer.from(text).toString('base64');

async function person(name){
  const email=`${name}.${randomUUID().slice(0,8)}@example.test`,user=await identity.provisionVerifiedIdentity('portal-'+randomUUID(),email,`Pessoa ${name} Fictícia`);
  assert.ok(user);return {id:user.id,email};
}
async function join_(who,company,profile,by=staff,sectors){
  const invite=await as(by,()=>portal.invite(company,{email:who.email,name:'Pessoa Fictícia',profile,sectors}),by===staff?'portal.client.manage':'portal.client.use');
  if(invite.code){const [office_,token]=invite.code.split('.');await acceptance.accept(office_,token,who.id);
    await assert.rejects(acceptance.accept(office_,token,who.id),status(404));}
  return invite.result;
}

async function access(){
  const [a,b]=await boss(()=>rows(`SELECT e.id,e.cnpj FROM core.establishments e JOIN payroll.employers p ON p.tenant_id=e.tenant_id AND p.establishment_id=e.id WHERE e.tenant_id=$1 AND e.status='active'
    AND EXISTS(SELECT 1 FROM tax.fiscal_documents d WHERE d.establishment_id=e.id) AND EXISTS(SELECT 1 FROM payroll.employees w WHERE w.employer_id=p.id AND w.status='active') ORDER BY e.cnpj LIMIT 2`,[tenant]));
  const ana=await person('ana'),bia=await person('bia'),caio=await person('caio'),davi=await person('davi');
  assert.equal(await join_(ana,a.id,'owner'),'invited');assert.equal(await join_(bia,b.id,'hr'),'invited');
  // The owner of the company invites others, but not another owner nor someone of another company.
  assert.equal(await join_(caio,a.id,'viewer',ana.id),'invited');assert.equal(await join_(davi,a.id,'finance',ana.id),'invited');
  await assert.rejects(as(ana.id,()=>portal.invite(a.id,{email:'x@example.test',name:'Xis',profile:'owner'})),status(403));
  await assert.rejects(as(ana.id,()=>portal.invite(b.id,{email:'x@example.test',name:'Xis',profile:'viewer'})),status(404));
  await assert.rejects(as(caio.id,()=>portal.invite(a.id,{email:'x@example.test',name:'Xis',profile:'viewer'})),status(403));
  const email=(await boss(()=>rows(`SELECT email FROM core.users WHERE id<>$1 AND email LIKE 'revisor@%'`,[staff])))[0].email;
  await assert.rejects(boss(()=>portal.invite(a.id,{email,name:'Equipe',profile:'viewer'})),status(409));

  const context=await as(ana.id,()=>portal.context());
  assert.equal(context.client,true);assert.equal(context.manage,false);assert.deepEqual(context.companies.map(c=>c.id),[a.id]);
  assert.equal((await identity.listMemberships(ana.id)).find(m=>m.tenantId===tenant).client,true);assert.equal((await identity.listMemberships(staff)).find(m=>m.tenantId===tenant).client,false);
  // A client has no permission of the office and cannot use its services.
  await assert.rejects(as(ana.id,async()=>{},'portal.client.manage'),status(403));
  for(const code of ['documents.read','portfolio.read','payroll.employee.read','fiscal.xml.read'])await assert.rejects(as(ana.id,async()=>{},code),status(403));

  // The database itself: every table with an office, read directly as the client.
  const tables=await boss(()=>rows(`SELECT table_schema||'.'||table_name AS name,bool_or(column_name='establishment_id') AS company FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') GROUP BY 1 HAVING bool_or(column_name='tenant_id') ORDER BY 1`));
  const own=new Set(['core.tenant_memberships','core.membership_roles','core.tenant_limits','core.establishments','payroll.employees','payroll.employers','payroll.leave_periods','engine.rule_packs','engine.rule_versions','docs.documents','portal.file_actions','portal.request_events','portal.request_documents','portal.candidate_links']);
  let checked=0;
  for(const user of [ana,bia,caio,davi]){
    const mine=user===bia?b.id:a.id;
    for(const table of tables){
      const seen=await as(user.id,()=>db.savepoint(()=>rows(`SELECT ${table.company?'establishment_id AS company':'NULL AS company'} FROM ${table.name} LIMIT 5000`)).catch(error=>{assert.equal(error.code,'42501',table.name+' '+error.message);return [];}));
      checked++;
      if(table.company)assert.ok(seen.every(r=>r.company===mine||r.company===null&&['portal.news','portal.events'].includes(table.name)),table.name);
      else if(!own.has(table.name))assert.equal(seen.length,0,table.name+' is open to the client');
    }
    assert.deepEqual((await as(user.id,()=>rows('SELECT id FROM core.establishments'))).map(r=>r.id),[mine]);
    const people=await as(user.id,()=>rows('SELECT p.establishment_id AS company FROM payroll.employees e JOIN payroll.employers p ON p.id=e.employer_id'));
    assert.equal(people.length>0,user!==davi);assert.ok(people.every(r=>r.company===mine));
    assert.ok((await as(user.id,()=>rows('SELECT department_code AS d FROM engine.rule_packs'))).every(r=>r.d==='PAYROLL'));
    assert.equal((await as(user.id,()=>rows('SELECT 1 FROM tax.fiscal_documents LIMIT 1'))).length,user===bia?0:1);
  }
  // Writing directly is also closed, including linking a file of another company to read it.
  const theirs=(await boss(()=>rows('SELECT source_document_id AS id FROM tax.fiscal_documents WHERE establishment_id=$1 AND source_document_id IS NOT NULL LIMIT 1',[b.id])))[0].id;
  const refuse=(sql,args)=>assert.rejects(as(ana.id,()=>db.query(sql,args)),error=>error.code==='42501');
  await refuse(`INSERT INTO portal.files(tenant_id,document_id,establishment_id,sector,kind,title,origin,created_by) VALUES($1,$2,$3,'GENERAL','OTHER','x','client',$4)`,[tenant,theirs,a.id,ana.id]);
  await refuse(`INSERT INTO portal.access(tenant_id,establishment_id,user_id,profile,sectors,created_by) VALUES($1,$2,$3,'owner',ARRAY['GENERAL'],$3)`,[tenant,b.id,ana.id]);
  await refuse(`INSERT INTO portal.news(tenant_id,title,body,ends_on,created_by) VALUES($1,'Título','Texto','2030-01-01',$2)`,[tenant,ana.id]);
  await refuse(`INSERT INTO core.membership_roles(tenant_id,user_id,role_id,department_code) SELECT $1,$2,id,'ALL' FROM core.roles WHERE code='partner-admin'`,[tenant,ana.id]);
  assert.equal((await as(ana.id,()=>db.query('UPDATE payroll.employees SET monthly_salary_cents=1'))).rowCount,0);
  assert.equal((await as(ana.id,()=>db.query('UPDATE tax.fiscal_documents SET status=$1',['rejected']).catch(e=>{assert.equal(e.code,'42501');return {rowCount:0};}))).rowCount,0);
  for(const call of [()=>portal.home(b.id),()=>portal.files(b.id),()=>portal.invoices(b.id,'2026-10'),()=>portal.listEmployees(b.id),()=>requests.list(b.id),()=>portal.openDocument(theirs)])await assert.rejects(as(ana.id,call),status(404));
  await assert.rejects(as(bia.id,()=>portal.invoices(b.id,'2026-10')),status(403));await assert.rejects(as(davi.id,()=>portal.listEmployees(a.id)),status(403));
  await assert.rejects(as(caio.id,()=>portal.addFile(caio.id,a.id,{fileName:'x.txt',mediaType:'text/plain',base64:b64('x'),sector:'GENERAL',kind:'OTHER'})),status(403));
  console.log(`Acesso OK: ${checked} leituras diretas em ${tables.length} tabelas por 4 pessoas; nada de outra empresa nem de outro setor`);
  return {a:a.id,b:b.id,ana,bia,caio,davi};
}

async function files({a,ana,caio,bia}){
  const invoices=await as(ana.id,()=>portal.invoices(a,'2026-10'));assert.ok(invoices.notes.length>10);
  assert.ok(invoices.notes.every(n=>['IN','OUT','TAKEN','PROVIDED'].includes(n.direction)));
  const note=invoices.notes[0];assert.ok((await as(ana.id,()=>portal.invoice(note.id))).items.length>0);
  // Client file: classified, never duplicated, seen by colleagues with the sector and by nobody else.
  const upload={fileName:'comprovante.txt',mediaType:'text/plain',base64:b64('comprovante fictício'),sector:'FISCAL',competence:'2026-12',kind:'RECEIPT'};
  const sent=await as(ana.id,()=>portal.addFile(ana.id,a,upload));assert.equal(sent.duplicate,false);
  assert.equal((await as(ana.id,()=>portal.addFile(ana.id,a,upload))).duplicate,true);
  assert.equal((await as(caio.id,()=>portal.openFile(caio.id,sent.id))).bytes.toString(),'comprovante fictício');
  await assert.rejects(as(bia.id,()=>portal.openFile(bia.id,sent.id)),status(404));
  const cnpj=(await boss(()=>rows('SELECT cnpj FROM core.establishments WHERE id=$1',[a])))[0].cnpj;
  const key='35270111222333000181550010000099991000001234',xml=`<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${key}" versao="4.00"><ide><mod>55</mod><serie>1</serie><nNF>9999</nNF><dhEmi>2027-01-05T10:00:00-03:00</dhEmi><tpNF>1</tpNF></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Fornecedor fictício</xNome></emit><dest><CNPJ>${cnpj}</CNPJ><xNome>Empresa</xNome></dest><det nItem="1"><prod><cProd>1</cProd><xProd>Item</xProd><NCM>85285200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod></det><total><ICMSTot><vProd>10.00</vProd><vNF>10.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;
  const file=await as(ana.id,()=>portal.addFile(ana.id,a,{fileName:'nota.xml',mediaType:'application/xml',base64:b64(xml),sector:'FISCAL',kind:'OTHER'}));
  assert.deepEqual([file.kind,file.direction,file.warning],['NFE','IN',null]);
  assert.equal((await as(ana.id,()=>portal.invoices(a,'2027-01'))).notes[0].origin,'client');

  // Publication with signature: hidden until published, signed once, and then fixed.
  const doc=await boss(()=>office.upload(staff,a,{fileName:'contrato.txt',mediaType:'text/plain',base64:b64('contrato fictício'),sector:'GENERAL',kind:'CONTRACT',dueOn:'2027-01-20',needs:'sign',publish:false}));
  await assert.rejects(as(ana.id,()=>portal.openFile(ana.id,doc.id)),status(404));
  await boss(()=>office.change(staff,doc.id,{publish:true}));
  assert.ok((await as(ana.id,()=>production.listNotifications(50))).some(n=>n.entityId===doc.id));
  await as(ana.id,()=>portal.openFile(ana.id,doc.id));
  assert.equal((await as(ana.id,()=>portal.home(a))).waitingTotal,1);
  await assert.rejects(as(ana.id,()=>portal.act(ana.id,doc.id,{action:'approved'})),status(400));await assert.rejects(as(caio.id,()=>portal.act(caio.id,doc.id,{action:'signed',signer:'Pessoa Fictícia'})),status(403));
  const signed=await as(ana.id,()=>portal.act(ana.id,doc.id,{action:'signed',signer:'Pessoa Fictícia'}));assert.equal(signed.sha256.trim(),createHash('sha256').update('contrato fictício').digest('hex'));
  await assert.rejects(as(ana.id,()=>portal.act(ana.id,doc.id,{action:'signed',signer:'Pessoa Fictícia'})),status(409));
  await assert.rejects(boss(()=>office.change(staff,doc.id,{remove:true})),status(409));
  const listed=(await as(caio.id,()=>portal.files(a))).find(f=>f.id===doc.id);assert.equal(listed.done.action,'signed');
  assert.ok((await as(ana.id,()=>portal.calendar(a,'2027-01-01','2027-02-28'))).some(i=>i.date==='2027-01-20'&&i.kind==='PAYMENT'));
  // Notices.
  await boss(()=>office.createNews(staff,{title:'Aviso geral',body:'Texto do aviso',sector:'GENERAL',endsOn:'2030-01-01'}));
  await boss(()=>office.createNews(staff,{title:'Aviso fiscal',body:'Texto do aviso',sector:'FISCAL',endsOn:'2030-01-01'}));
  assert.equal((await as(ana.id,()=>portal.home(a))).news.length,2);
  await boss(()=>office.createEvent(staff,{title:'Aniversário da cidade',date:'2027-03-16',kind:'HOLIDAY',sector:'GENERAL',establishmentId:a}));
  console.log('Documentos OK: classificação, repetição, publicação, assinatura única e avisos');
}

const digit=key=>{let sum=0;for(let i=0;i<43;i++)sum+=Number(key[42-i])*(2+i%8);const rest=sum%11;return key+(rest<2?0:11-rest);};
/** Fictitious note with a valid key. */
function note(number,from,to){
  const key=digit('352701'+from+'55001'+String(number).padStart(9,'0')+'100001234');
  return `<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe${key}" versao="4.00"><ide><mod>55</mod><serie>1</serie><nNF>${number}</nNF><dhEmi>2027-01-06T10:00:00-03:00</dhEmi><tpNF>1</tpNF></ide><emit><CNPJ>${from}</CNPJ><xNome>Emitente fictício</xNome></emit><dest><CNPJ>${to}</CNPJ><xNome>Destinatário fictício</xNome></dest><det nItem="1"><prod><cProd>1</cProd><xProd>Item</xProd><NCM>85285200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod></det><total><ICMSTot><vProd>10.00</vProd><vNF>10.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;
}
async function bulk({a,b,ana,bia,caio}){
  const cnpj=(await boss(()=>rows('SELECT cnpj FROM core.establishments WHERE id=$1',[a])))[0].cnpj,other='11222333000181';
  const zip=files=>({fileName:'notas.zip',base64:Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name,text])=>[name,strToU8(text)])))).toString('base64')});
  const mixed=zip({'jan/1.xml':note(101,other,cnpj),'jan/2.xml':note(102,cnpj,other),'jan/copia.xml':note(101,other,cnpj),'jan/quebrado.xml':'<nfeProc><NFe>','leia.pdf':'x'});
  const got=await as(ana.id,()=>portal.addZip(ana.id,a,mixed));console.log('  ZIP misto:',JSON.stringify(got));
  assert.deepEqual([got.directions.IN,got.directions.OUT,got.duplicates,got.ignored],[1,1,1,1]);assert.equal(got.added+got.failed.length,3);
  assert.equal((await as(ana.id,()=>portal.addZip(ana.id,a,mixed))).directions.IN,undefined);
  assert.deepEqual((await as(ana.id,()=>portal.invoices(a,'2027-01'))).notes.filter(n=>/\b10[12]\b/.test(n.number)).map(n=>n.direction).sort(),['IN','OUT']);
  await assert.rejects(as(caio.id,()=>portal.addZip(caio.id,a,mixed)),status(403));await assert.rejects(as(bia.id,()=>portal.addZip(bia.id,b,mixed)),status(403));await assert.rejects(as(ana.id,()=>portal.addZip(ana.id,b,mixed)),status(404));
  await assert.rejects(as(ana.id,()=>portal.addZip(ana.id,a,{fileName:'x.zip',base64:b64('x')})),status(400));
  const start=performance.now(),many=await as(ana.id,()=>portal.addZip(ana.id,a,zip(Object.fromEntries(Array.from({length:300},(_,i)=>[i+'.xml',note(1000+i,other,cnpj)])))));
  assert.equal(many.added,300);const zipTime=performance.now()-start,imported=await boss(()=>office.importNotes(staff,a));
  assert.equal(imported.more,true);assert.ok(imported.imported>0,JSON.stringify(imported.failed.slice(0,3)));assert.equal(imported.imported+imported.failed.length,200);
  console.log(`Notas em ZIP OK: 300 notas em ${Math.round(zipTime)} ms; ${imported.imported} importadas no Fiscal e ${imported.failed.length} mantidas na lista`);
}
async function mailing({a,b,ana,caio}){
  const publish=(company,n)=>boss(()=>office.upload(staff,company,{fileName:`aviso${n}.txt`,mediaType:'text/plain',base64:b64('aviso fictício '+n),sector:'GENERAL',kind:'OTHER',needs:'none',publish:true})),digests=()=>boss(()=>rows(`SELECT recipient_user_id AS "user",payload FROM notifications.events WHERE event_type='PORTAL_DIGEST'`));
  const send=async now=>(await boss(()=>mail.queue(now))).clients,settings=()=>boss(()=>mail.settings(staff)),later=minutes=>new Date(Date.now()+minutes*60_000);
  const first=await settings();assert.deepEqual([first.clients.mode,first.team.mode,first.ready,first.mine],['off','off',false,true]);
  await publish(a,1);assert.equal(await send(new Date()),0);
  await boss(()=>mail.setMode(staff,'clients','soon'));assert.equal(await send(new Date()),0,'o que é anterior não sai');
  await publish(a,2);await mail.automatic(staff);assert.equal((await digests()).length,0,'sem servidor nada entra na fila');
  // The setting belongs to the office, and a person of the client neither reads it nor writes messages.
  assert.equal((await as(ana.id,()=>rows('SELECT 1 FROM portal.mail_settings'))).length,0);
  await assert.rejects(as(ana.id,()=>db.query("INSERT INTO portal.mail_settings(tenant_id,mode,updated_by) VALUES($1,'soon',$2)",[tenant,ana.id])),error=>error.code==='42501');
  assert.equal((await as(caio.id,()=>mail.preference(caio.id,'clients'))).enabled,true);await as(caio.id,()=>mail.setPreference(caio.id,'clients',false));assert.equal((await as(caio.id,()=>mail.preference(caio.id,'clients'))).enabled,false);
  assert.equal(await send(new Date()),2);let made=await digests();assert.ok(made.some(d=>d.user===ana.id)&&made.every(d=>d.user!==caio.id));
  assert.ok(made.every(d=>Object.keys(d.payload).sort().join()==='link,news,office'&&d.payload.news==='Há 1 aviso novo'));
  assert.equal(await send(later(90)),0,'cada aviso sai uma vez');await publish(a,3);assert.equal(await send(later(30)),0,'no máximo um por hora');assert.equal(await send(later(61)),2);
  await boss(()=>mail.setMode(staff,'clients','daily'));await publish(a,4);assert.equal(await send(later(62)),0,'um por dia');
  const tomorrow=new Date(Date.now()+86_400_000).toISOString().slice(0,10);assert.equal(await send(new Date(tomorrow+'T10:00:00Z')),0,'antes das 8h');assert.equal(await send(new Date(tomorrow+'T23:00:00Z')),2);
  // Delivery through a server that only exists in this process.
  const {createServer}=await import('node:net'),received=[],server=createServer(socket=>{let data=false,buffer='';const say=text=>socket.write(text+'\r\n');say('220 teste');socket.on('error',()=>{});socket.on('data',chunk=>{buffer+=chunk;
    for(;;){if(data){const end=buffer.indexOf('\r\n.\r\n');if(end<0)return;received.push(buffer.slice(0,end));buffer=buffer.slice(end+5);data=false;say('250 ok');continue;}
      const line=buffer.indexOf('\r\n');if(line<0)return;const command=buffer.slice(0,line).toUpperCase();buffer=buffer.slice(line+2);if(command==='DATA'){data=true;say('354 envie');}else if(command==='QUIT'){say('221 fim');socket.end();}else say('250 ok');}});});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  try{Object.assign(env,{ORBE_SMTP_HOST:'127.0.0.1',ORBE_SMTP_PORT:server.address().port,ORBE_SMTP_FROM:'orbe@example.test'});assert.equal((await settings()).ready,true);await postman.tick();}
  finally{delete env.ORBE_SMTP_HOST;delete env.ORBE_SMTP_FROM;postman.onModuleDestroy();await new Promise(done=>server.close(done));}
  const text=received.join('\n').replace(/=\r\n/g,'');assert.equal(received.length,6);assert.ok(text.includes(ana.email)&&!text.includes(caio.email)&&text.includes('/portal'));
  const company=(await boss(()=>rows('SELECT cnpj,legal_name AS name FROM core.establishments WHERE id=$1',[a])))[0];assert.ok(!text.includes(company.cnpj)&&!text.includes(company.name)&&!text.includes('aviso1')&&!text.includes('aviso2'));
  await boss(()=>mail.setMode(staff,'clients','off'));console.log('Avisos por e-mail OK: desligado e sem servidor não preparam nada; intervalo, escolha da pessoa e entrega em servidor de teste local');
}

async function teamMail({a,ana,caio}){
  const send=async now=>(await boss(()=>mail.queue(now))).team,later=minutes=>new Date(Date.now()+minutes*60_000),mode=value=>boss(()=>mail.setMode(staff,'team',value));
  const ask=(subject,sector='GENERAL')=>as(ana.id,()=>requests.create(ana.id,a,{kind:'GENERAL',sector,data:{subject,description:'Texto fictício do pedido'},documents:[],submit:true}));
  const digests=()=>boss(()=>rows(`SELECT recipient_user_id AS "user",payload FROM notifications.events WHERE event_type='PORTAL_TEAM_DIGEST' ORDER BY created_at`));
  const team=(await boss(()=>rows(`SELECT DISTINCT mr.user_id AS id FROM core.membership_roles mr JOIN core.role_permissions rp ON rp.role_id=mr.role_id JOIN core.permissions p ON p.id=rp.permission_id JOIN core.tenant_memberships m ON m.tenant_id=mr.tenant_id AND m.user_id=mr.user_id AND m.status='active' WHERE mr.tenant_id=$1 AND p.code='portal.client.manage'`,[tenant]))).map(r=>r.id);
  assert.ok(team.length>1&&team.includes(staff));
  await ask('Pedido antes de ligar');assert.equal(await send(later(0)),0,'desligado');await mode('soon');assert.equal(await send(later(0)),0,'o que é anterior não sai');
  const request=await ask('Pedido Sigiloso');await mail.automatic(staff);assert.equal((await digests()).length,0,'sem servidor nada entra na fila');
  await boss(()=>mail.setPreference(staff,'team',false));assert.equal((await boss(()=>mail.settings(staff))).mine,false);
  // The same request and its message count once, and the client receives nothing of this.
  await as(ana.id,()=>requests.message(ana.id,request.id,'Complemento fictício'));
  assert.equal(await send(later(1)),team.length-1);let made=await digests();assert.ok(made.every(d=>team.includes(d.user)&&d.user!==staff));
  assert.ok(made.every(d=>Object.keys(d.payload).sort().join()==='link,news,office'&&d.payload.news==='Há 1 solicitação de cliente esperando'&&d.payload.link.endsWith('/atendimento')&&!JSON.stringify(d.payload).includes('Sigiloso')));
  // Handled before the next message: nobody is called.
  const second=await ask('Outro pedido');assert.equal(await send(later(30)),0,'no máximo um por hora');await boss(()=>requests.decide(staff,second.id,{decision:'review',revision:1}));assert.equal(await send(later(90)),0,'já em análise');
  // While the office analyses it, the client still writes, but neither cancels nor changes it.
  await assert.rejects(as(ana.id,()=>requests.cancel(ana.id,second.id)),status(409));await assert.rejects(as(caio.id,()=>requests.cancel(caio.id,second.id)),status(403));
  await as(ana.id,()=>requests.message(ana.id,second.id,'Nova mensagem'));assert.equal((await as(ana.id,()=>requests.detail(second.id))).status,'review');assert.equal(await send(later(90)),team.length-1,'mensagem em pedido aberto');
  // Each person only hears about the chosen sectors. The rest stays unmailed and goes out if the choice is widened.
  const others=team.filter(id=>id!==staff),limit=list=>Promise.all([]).then(async()=>{for(const id of others)await boss(()=>mail.setSectors(staff,id,list));});
  const seen=(await as(others[0],()=>mail.settings(others[0]),'portal.client.manage')).people;assert.deepEqual([seen.length,seen.every(p=>p.name&&p.sectors.length===5),seen.find(p=>p.you).id,seen.find(p=>p.id===staff).receives],[team.length,true,others[0],false]);
  await limit(['FISCAL']);await ask('Assunto do Pessoal','PAYROLL');assert.equal(await send(later(160)),0,'setor fora da escolha');
  await ask('Assunto do Fiscal','FISCAL');assert.equal(await send(later(160)),others.length);assert.equal((await digests()).at(-1).payload.news,'Há 1 solicitação de cliente esperando');
  await limit(['PAYROLL','FISCAL','GENERAL','CORPORATE','ACCOUNTING']);assert.equal((await boss(()=>rows('SELECT 1 FROM portal.mail_sectors'))).length,0,'todos é o mesmo que sem escolha');
  assert.equal(await send(later(230)),others.length,'o que esperava sai');
  await assert.rejects(boss(()=>mail.setSectors(staff,ana.id,['FISCAL'])),status(404));
  await boss(()=>mail.setPreference(staff,'team',true));await mode('off');await ask('Depois de desligar');assert.equal(await send(later(300)),0);
  console.log(`Avisos à equipe OK: ${team.length} pessoas atendem; só pedido que espera resposta e do setor escolhido, uma vez, sem conteúdo`);
}

async function hiring({a,ana,caio}){
  const cpf='529.982.247-25',data={mode:'urgent',person:{name:'Candidata Fictícia'},contract:{startDate:'2027-02-01',role:'Auxiliar',cbo:'411005',category:'101',salaryCents:'250000',salaryUnit:'5',type:'2',experience:true,endDate:'2027-03-17'},schedule:{},transport:{wants:'no'},benefits:[],examDate:'2027-01-28'};
  const draft=await as(ana.id,()=>requests.create(ana.id,a,{kind:'ADMISSION',data,documents:[],submit:false}));assert.equal(draft.status,'draft');
  await assert.rejects(as(ana.id,()=>requests.update(ana.id,draft.id,{revision:1,data,documents:[],submit:true})),status(400));
  // The candidate fills in the personal data with a link used once.
  const {token}=await as(ana.id,()=>requests.candidateLink(ana.id,draft.id));
  assert.ok((await candidate.open('10.0.0.1',{token})).company);
  await candidate.submit('10.0.0.1',{token,data:{cpf,name:'Candidata Fictícia',birthDate:'1995-04-10',race:'3'}});
  await assert.rejects(candidate.open('10.0.0.1',{token}),status(404));await assert.rejects(candidate.submit('10.0.0.1',{token,data:{}}),status(404));
  const filled=await as(ana.id,()=>requests.candidateData(draft.id));assert.equal(filled.status,'received');assert.equal(filled.data.race,'3');
  await assert.rejects(as(caio.id,()=>requests.candidateData(draft.id)),status(403));
  const ready={...data,person:{...data.person,...filled.data}};
  const sent=await as(ana.id,()=>requests.update(ana.id,draft.id,{revision:1,data:ready,documents:[],submit:true}));assert.equal(sent.status,'sent');
  assert.equal((await as(caio.id,()=>requests.detail(draft.id))).data.person.race,undefined);
  await assert.rejects(as(ana.id,()=>requests.update(ana.id,draft.id,{revision:2,data:ready,documents:[],submit:true})),status(409));
  const raw=(await boss(()=>rows('SELECT subject_ciphertext::text||payload_ciphertext::text||checks::text||result::text AS t FROM portal.requests WHERE id=$1',[draft.id])))[0].t;assert.equal(raw.includes('Candidata'),false);
  assert.ok((await boss(()=>requests.queue('sent'))).some(r=>r.id===draft.id&&r.subject==='Candidata Fictícia'));
  await assert.rejects(boss(()=>requests.decide(staff,draft.id,{decision:'information',revision:2})),status(400));
  await boss(()=>requests.decide(staff,draft.id,{decision:'information',revision:2,message:'Envie o comprovante de endereço.'}));
  await as(ana.id,()=>requests.message(ana.id,draft.id,'Segue o endereço.'));
  const options=await boss(()=>requests.options(draft.id));
  const done=await boss(()=>requests.decide(staff,draft.id,{decision:'approved',revision:4,employeeCode:'PORTAL-1',categoryCode:options.categoryCode||undefined}));assert.ok(done.result.employeeId);
  const team=await as(ana.id,()=>portal.listEmployees(a));assert.ok(team.some(e=>e.id===done.result.employeeId&&e.name==='Candidata Fictícia'));
  assert.ok((await as(ana.id,()=>portal.calendar(a,'2027-03-01','2027-03-31'))).some(i=>i.kind==='CONTRACT_END'&&i.date==='2027-03-17'));
  const again=await as(ana.id,()=>requests.check(a,{kind:'ADMISSION',data:ready,documents:[]}));assert.ok(again.checks.some(c=>c.code==='ACTIVE'));
  await assert.rejects(boss(()=>requests.decide(staff,draft.id,{decision:'rejected',revision:5,message:'Teste'})),status(409));
  console.log('Admissão OK: link do candidato de uso único, dados cifrados, pedido de informação e cadastro sem digitar de novo');
  return done.result.employeeId;
}

async function payroll({a,ana,bia,davi},hired){
  const team=await as(ana.id,()=>portal.listEmployees(a)),worker=team.filter(e=>e.id!==hired&&e.status==='active').sort((x,y)=>x.admission<y.admission?-1:1)[0];
  const vacation={startDate:'2027-03-08',days:30,sellDays:0,advance13:false,splitConsent:false,absences:0,restDay:0,justification:'Histórico conferido com o escritório.'};
  if(addDays(worker.admission,366)>'2027-03-08')throw Error('fixture');
  // The holiday of the city, registered by the office, stops the start two days before it.
  const near=await as(ana.id,()=>requests.check(a,{kind:'VACATION',employeeId:worker.id,data:{...vacation,startDate:'2027-03-15'},documents:[]}));assert.ok(near.checks.some(c=>c.code==='START'&&c.text.includes('Aniversário')));
  await assert.rejects(as(ana.id,()=>requests.create(ana.id,a,{kind:'VACATION',employeeId:hired,data:vacation,documents:[],submit:true})),status(400));
  const request=await as(ana.id,()=>requests.create(ana.id,a,{kind:'VACATION',employeeId:worker.id,data:vacation,documents:[],submit:true}));
  await boss(()=>requests.decide(staff,request.id,{decision:'approved',revision:1}));
  const leave=await as(ana.id,()=>rows(`SELECT status,requested_days AS days,starts_on::text AS "from" FROM payroll.leave_periods WHERE employee_id=$1`,[worker.id]));assert.deepEqual(leave,[{status:'approved',days:30,from:'2027-03-08'}]);
  await assert.rejects(as(ana.id,()=>requests.create(ana.id,a,{kind:'ABSENCE',employeeId:worker.id,data:{leaveType:'OTHER',startDate:'2027-03-10',endDate:'2027-03-12'},documents:[],submit:true})),status(400));

  const other=team.find(e=>e.id!==hired&&e.id!==worker.id&&e.status==='active');
  const leaving={reason:'NO_CAUSE',date:'2026-12-31',notice:'paid',overdueDays:0,dependents:0,impediment:'no',justification:'Teste'};
  const {result}=await as(ana.id,()=>requests.check(a,{kind:'TERMINATION',employeeId:other.id,data:leaving,documents:[]}));
  assert.ok(result.preview.lines.some(l=>l.code==='SALARY'));assert.ok(BigInt(result.preview.grossCents)>0n);assert.ok(result.preview.missing.some(m=>m.includes('FGTS')));
  console.log('  prévia de rescisão:',result.preview.lines.map(l=>`${l.label} ${l.amountCents}`).join(' | '),'líquido',result.preview.netCents);
  const exit=await as(ana.id,()=>requests.create(ana.id,a,{kind:'TERMINATION',employeeId:other.id,data:leaving,documents:[],submit:true}));
  assert.ok((await boss(()=>requests.decide(staff,exit.id,{decision:'approved',revision:1}))).result.eventId);

  const items=[{employeeId:worker.id,type:'OVERTIME_50',value:2500},{employeeId:worker.id,type:'BONUS',value:15000}];
  const entries=await as(ana.id,()=>requests.create(ana.id,a,{kind:'ENTRIES',competence:'2027-01',data:{items},documents:[],submit:true}));
  await assert.rejects(boss(()=>requests.decide(staff,entries.id,{decision:'approved',revision:1})),status(400));
  assert.deepEqual((await boss(()=>requests.decide(staff,entries.id,{decision:'approved',revision:1,apply:false}))).result,{applied:false});

  const before=competence=>()=>requests.previousEntries(a,competence);
  assert.deepEqual(await as(ana.id,before('2027-02')),{competence:'2027-01',items,left:0});assert.equal((await as(ana.id,before('2027-03'))).items.length,0);
  await assert.rejects(as(bia.id,before('2027-02')),status(404));await assert.rejects(as(davi.id,before('2027-02')),status(403));

  const lines=['Funcionário;Data;Entrada;Saída almoço;Volta;Saída'];
  for(let day='2026-12-01';day<='2026-12-29';day=addDays(day,1))if(![0,6].includes(new Date(day+'T00:00:00Z').getUTCDay())&&day!=='2026-12-25')lines.push([day==='2026-12-01'?worker.name:'',day.split('-').reverse().join('/'),'08:00','12:00','13:00',day==='2026-12-02'?'18:00':'17:00'].join(';'));
  lines.push('Pessoa Desconhecida;01/12/2026;08:00;12:00;13:00;17:00');
  const sheet=await as(ana.id,()=>production.uploadDocument(ana.id,{fileName:'ponto.csv',mediaType:'text/csv',base64:b64(lines.join('\n')),departmentCode:'PAYROLL'}));
  const first=await as(ana.id,()=>requests.readTime(a,{documentId:sheet.id,competence:'2026-12'}));assert.equal(first.people.length,0);assert.equal(first.columns.saved,false);
  const read=await as(ana.id,()=>requests.readTime(a,{documentId:sheet.id,competence:'2026-12',mapping:first.columns.mapping}));
  assert.deepEqual(read.people.map(p=>p.employeeId),[worker.id]);assert.deepEqual(read.unknown,[{label:'Pessoa Desconhecida',days:1}]);
  assert.equal((await as(ana.id,()=>requests.readTime(a,{documentId:sheet.id,competence:'2026-12'}))).columns.saved,true);
  await assert.rejects(as(bia.id,()=>requests.readTime(a,{documentId:sheet.id,competence:'2026-12'})),status(404));
  await assert.rejects(as(ana.id,()=>requests.suggestTime(a,sheet.id)),status(503));
  const time={journeyMinutes:480,workdays:[1,2,3,4,5],people:read.people.map(({employeeId,days})=>({employeeId,days})),source:{documentId:sheet.id,format:'TABLE'},justification:'Conferido'};
  const clock=await as(ana.id,()=>requests.create(ana.id,a,{kind:'TIMESHEET',competence:'2026-12',data:time,documents:[{id:sheet.id,kind:'TIME_FILE'}],submit:true}));
  const detail=await boss(()=>requests.detail(clock.id));assert.equal(detail.details.people[0].extraMinutes,60);
  assert.ok((await boss(()=>portal.openDocument(sheet.id))).bytes.length>0);
  assert.deepEqual((await boss(()=>requests.options(clock.id))).types.map(t=>t.code),['OVERTIME_50']);
  await as(ana.id,()=>requests.cancel(ana.id,clock.id));
  console.log('Pessoal OK: férias, afastamento sobreposto, prévia de rescisão, lançamentos e ponto por planilha');
}

async function reports({a,ana,bia}){
  const run=(await boss(()=>rows(`SELECT r.id,r.competence FROM payroll.runs r JOIN payroll.employers p ON p.id=r.employer_id WHERE p.establishment_id=$1 AND r.status='requires_review' LIMIT 1`,[a])))[0];
  const reviewer=(await boss(()=>rows(`SELECT id FROM core.users WHERE email LIKE 'revisor@%'`)))[0].id;
  await boss(()=>office.setRule(staff,{report:'PAYROLL_SUMMARY',mode:'automatic'}));
  await db.withTenantContext(reviewer,tenant,()=>engines.approvePayrollRun(reviewer,run.id));
  await boss(async()=>{
    await db.query(`INSERT INTO tax.period_closures(tenant_id,establishment_id,competence,status,summary,closed_by) VALUES($1,$2,'2026-10','closed','{}',$3)`,[tenant,a,staff]);
    await db.query(`INSERT INTO accounting.period_closures(tenant_id,establishment_id,competence,status,summary,closed_by) VALUES($1,$2,'2026-10','closed','{}',$3)`,[tenant,a,staff]);
  });
  await reporter.automatic(staff);await reporter.automatic(staff);
  const made=(await as(ana.id,()=>portal.files(a))).filter(f=>f.origin==='system');assert.deepEqual(made.map(f=>f.kind),['PAYROLL_SUMMARY']);
  assert.ok((await as(ana.id,()=>portal.openFile(ana.id,made[0].id))).bytes.toString('latin1').startsWith('%PDF'));
  // Review mode: prepared, but the client only sees it after the office publishes.
  assert.equal((await boss(()=>office.generate(staff,{report:'TAX_SUMMARY',competence:'2026-10',establishmentId:a,publish:false}))).created,1);
  assert.equal((await boss(()=>office.generate(staff,{report:'TRIAL_BALANCE',competence:'2026-10',establishmentId:a,publish:true}))).created,1);
  assert.equal((await boss(()=>office.generate(staff,{report:'TRIAL_BALANCE',competence:'2026-10',establishmentId:a,publish:true}))).created,0);
  assert.deepEqual((await as(ana.id,()=>portal.files(a))).filter(f=>f.origin==='system').map(f=>f.kind).sort(),['PAYROLL_SUMMARY','TRIAL_BALANCE']);
  assert.equal((await as(bia.id,()=>portal.files(bia.company))).filter(f=>f.origin==='system').length,0);
  if(process.env.ORBE_PORTAL_PDF){const {writeFileSync}=await import('node:fs');for(const f of (await boss(()=>office.files())).filter(f=>f.origin==='system'))writeFileSync(join(process.env.ORBE_PORTAL_PDF,f.kind+'.pdf'),(await boss(()=>portal.readDocument(f.documentId))).bytes);}
  console.log('Relatórios OK: automático, revisão e publicação, sem repetir');
}
async function leaving({a,ana,davi}){
  const people=await as(ana.id,()=>portal.people(a)),of=email=>people.find(p=>p.email===email).id;
  await assert.rejects(as(davi.id,()=>portal.revoke(of(ana.email))),status(404));
  await assert.rejects(as(ana.id,()=>portal.revoke(of(ana.email))),status(403));
  await as(ana.id,()=>portal.revoke(of(davi.email)));
  assert.deepEqual((await as(davi.id,()=>portal.context())).companies,[]);assert.equal((await as(davi.id,()=>rows('SELECT 1 FROM tax.fiscal_documents LIMIT 1'))).length,0);
  await boss(()=>portal.revoke(of(ana.email)));await assert.rejects(as(ana.id,()=>portal.home(a)),status(404));
  console.log('Retirada de acesso OK: vale na consulta seguinte');
}
try{
  const people=await access();people.bia.company=people.b;
  await files(people);await bulk(people);await mailing(people);await teamMail(people);const hired=await hiring(people);await payroll(people,hired);await reports(people);await leaving(people);
  console.log('Portal OK.');
}finally{await app.close();rmSync(storage,{recursive:true,force:true});}
