// Offline test. All credentials, documents, signatures and government responses are test doubles.
// Only the service layer and the PostgreSQL transaction are real. No HTTP transport is constructed.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {parseEnv} from 'node:util';
const root=resolve(import.meta.dirname,'../..');
const url=new URL(process.env.DATABASE_URL);
assert.ok(process.env.NODE_ENV==='test'&&url.hostname==='127.0.0.1'&&url.port&&url.port!=='5432'&&!url.search,
  'Use uma cópia isolada do banco local em porta de testes.');
const configured=new URL(parseEnv(readFileSync(resolve(root,'.env'),'utf8')).DATABASE_URL);
assert.ok((url.port||'5432')!==(configured.port||'5432'),'A porta de testes coincide com a instalação principal.');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const {TenantDatabaseService}=await import('../../apps/api/dist/database/tenant-database.service.js');
const {OfficialIntegrationsService}=await import('../../apps/api/dist/official/official-integrations.service.js');
const {OfficialGovernmentAdaptersService}=await import('../../apps/api/dist/official/official-government-adapters.service.js');
const pg=createRequire(new URL('../../apps/api/package.json',import.meta.url))('pg');
const pool=new pg.Pool({connectionString:url.href});
const db=new TenantDatabaseService(pool);
const tenant='00000000-0000-4000-8000-000000000001';
const user=process.env.ORBE_AUTOMATION_USER_ID;
const undo=new Error('Rollback');
const documents=new Map();
const eventId='ID'+'1'.repeat(34);
const protocol='1.2.202612.00000000001';
const responses=[],requests=[];
const fakeTransport={request:async request=>{
  requests.push(request);
  const result=responses.shift();
  if(result==='timeout')throw new Error('simulated timeout');
  return {status:result.status,body:Buffer.from(result.content)};
}};
function answer(operation,content){
  const method=operation==='send'?'EnviarLoteEventos':'ConsultarLoteEventos';
  const tag=operation==='send'?'retornoEnvioLoteEventos':'retornoProcessamentoLoteEventos';
  const xml='<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><'+method+'Response><'+method+
    'Result><eSocial><'+tag+'>'+content+'</'+tag+'></eSocial></'+method+'Result></'+method+'Response></s:Body></s:Envelope>';
  responses.push({status:200,content:xml});
}
const fakeSecurity={
  connector:async id=>id==='nfse'?{systemCode:'NFSE_NACIONAL',environment:'HOMOLOGATION',certificateId:'fake',
    endpointUrl:'https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional',apiVersion:'1.01'}:
    {systemCode:'ESOCIAL',environment:'HOMOLOGATION',certificateId:'fake',endpointUrl:'https://webservices.producaorestrita.esocial.gov.br/send',
      extraConfig:{consultEndpointUrl:'https://webservices.producaorestrita.esocial.gov.br/consult'}},
  credentialMaterial:async()=>({subject:'CN=Simulado:11222333000181',id:'fake'}),
  assertGrantorEstablishment:async()=>{},assertProcuration:async()=>{}
};
const schema={validate:async()=>({valid:true,schemaVersion:'simulated'})};
const signature={verify:async()=>({verified:true,report:'simulated'})};
const adapters=new OfficialGovernmentAdaptersService(fakeTransport,fakeSecurity,schema,signature,{});
const service=new OfficialIntegrationsService(db,{get:async key=>documents.get(key)},schema,signature,adapters);
const run=fn=>db.withTenantContext(user,tenant,fn);
const testId=randomUUID();
const doc=async(xml,dept)=>{
  const key=testId+'/'+randomUUID();
  const bytes=Buffer.from(xml);
  documents.set(key,bytes);
  return (await db.query(`INSERT INTO docs.documents(tenant_id,storage_key,file_name,media_type,byte_size,sha256,department_code,scan_status)
    VALUES($1,$2,'simulated.xml','application/xml',$3,$4,$5,'clean') RETURNING id`,
    [tenant,key,bytes.length,createHash('sha256').update(bytes).digest('hex'),dept])).rows[0].id;
};
try{
  await run(async()=>{
    const {id:establishmentId,cnpj:grantorCnpj}=(await db.query(`SELECT id,cnpj FROM core.establishments
      WHERE tenant_id=$1 AND legal_name='Controle A · Teste ORBE'`,[tenant])).rows[0];
    const pass={connectorId:'esocial',grantorCnpj};
    const success='<status><cdResposta>201</cdResposta></status><dadosRecepcaoLote><protocoloEnvio>'+protocol+'</protocoloEnvio></dadosRecepcaoLote>';
    for(const state of ['accepted','rejected','timeout']){
      const xml='<eSocial><evtRemun Id="'+eventId+'"><ideEvento><tpAmb>2</tpAmb></ideEvento><ideEmpregador>'+
        '<tpInsc>1</tpInsc><nrInsc>'+grantorCnpj.slice(0,8)+'</nrInsc></ideEmpregador></evtRemun><Signature>simulated-'+state+'</Signature></eSocial>';
      const sourceDocumentId=await doc(xml,'PAYROLL');
      const pkg=await service.prepareEsocialEvent(user,{establishmentId,sourceDocumentId,environment:'HOMOLOGATION',eventCode:'S-1200',competence:'2026-12'});
      assert.equal(pkg.status,'prepared');
      if(state==='timeout')responses.push('timeout');
      else answer('send',success);
      const posted=await service.transmitEsocialSubmission(user,pkg.id,pass);
      assert.equal(posted.status,state==='timeout'?'blocked':'submitted_externally');
      const sent=requests.length;
      await assert.rejects(service.transmitEsocialSubmission(user,pkg.id,pass),{status:409});
      assert.equal(requests.length,sent);
      if(state!=='timeout'){
        answer('query','<status><cdResposta>101</cdResposta></status>');
        assert.equal((await service.consultEsocialSubmission(user,pkg.id,pass)).status,'submitted_externally');
        const result=state==='accepted'?'<processamento><cdResposta>201</cdResposta></processamento><recibo><nrRecibo>SIMULATED.000001</nrRecibo></recibo>':
          '<processamento><cdResposta>401</cdResposta></processamento>';
        answer('query',success+'<retornoEventos><evento Id="'+eventId+'"><retornoEvento><eSocial><retornoEvento>'+result+
          '</retornoEvento></eSocial></retornoEvento></evento></retornoEventos>');
        const processed=await service.consultEsocialSubmission(user,pkg.id,pass);
        assert.equal(processed.status,state);
        assert.equal(processed.receiptDetected,state==='accepted');
      }
      console.log('Simulação local eSocial OK',state,'e prevenção de reenvio');
    }
    for(const match of [true,false]){
      const id='DPS'+(match?'1':'2').repeat(42);
      const xml='<DPS><infDPS Id="'+id+'"><tpAmb>2</tpAmb><prest><CNPJ>'+grantorCnpj+'</CNPJ></prest></infDPS></DPS>';
      const args={establishmentId,grantorCnpj,connectorId:'nfse',sourceDocumentId:await doc(xml,'FISCAL')};
      const key='1'.repeat(50);
      responses.push({status:201,content:JSON.stringify({idDps:match?id:'outra',tipoAmbiente:2,chaveAcesso:key,
        nfseXmlGZipB64:gzipSync('<NFSe/>').toString('base64')})});
      const result=await service.transmitNfseDps(user,args);
      assert.equal(result.status,match?'submitted_externally':'blocked');
      assert.equal(result.protocolDetected,false);
      assert.equal(gunzipSync(Buffer.from(JSON.parse(requests.at(-1).body).dpsXmlGZipB64,'base64')).toString(),xml);
      await assert.rejects(service.transmitNfseDps(user,args),{status:409});
      console.log('Simulação local DPS OK',match?'chave retornada':'resposta de outra DPS bloqueada');
    }
    assert.equal(responses.length,0);
    assert.equal(requests.length,9);
    throw undo;
  });
}catch(error){
  if(error!==undo)throw error;
  await run(async()=>assert.equal((await db.query('SELECT id FROM docs.documents WHERE tenant_id=$1 AND storage_key LIKE $2',[tenant,testId+'/%'])).rowCount,0));
  console.log('Reversão confirmada. Nenhuma conexão com os serviços externos.');
}finally{await pool.end();}
