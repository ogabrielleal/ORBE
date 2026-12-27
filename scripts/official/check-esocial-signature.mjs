// Local XMLDSig compatibility test only. No access to user certificates or government services.
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
const base=resolve(import.meta.dirname,'../..');
const manifest=JSON.parse(readFileSync(resolve(base,'var/official-schemas/manifest.json'),'utf8'));
const pack=manifest.packages.find(p=>p.system==='ESOCIAL'&&p.status==='installed');
if(!pack||!/^esocial[/\\][a-zA-Z0-9_.-]+$/.test(pack.directory))throw Error('Install the eSocial XSDs first.');
const bindings=[
  [resolve(base,'apps/api/dist/official/official-xml-signer.js'),'/signer.mjs'],
  [resolve(base,'apps/api/dist/official/official-xml-signature.js'),'/verify.mjs'],
  [resolve(base,'var/official-schemas',pack.directory),'/xsd']
];
function offline(){
  return (async()=>{
    const {registerHooks}=await import('node:module');
    // Only the application framework decorator is replaced. The sign and verify routines are compiled ORBE code.
    registerHooks({resolve(id,context,next){
      if(id==='@nestjs/common')return {shortCircuit:true,url:'data:text/javascript,export const Injectable=()=>klass=>klass'};
      return next(id,context);
    }});
    const {OfficialXmlSigner}=await import('/signer.mjs');
    const {OfficialXmlSignatureVerifier}=await import('/verify.mjs');
    const {strict:assert}=await import('node:assert');
    const {randomBytes}=await import('node:crypto');
    const {execFileSync:run}=await import('node:child_process');
    const {readFileSync:read,writeFileSync:write}=await import('node:fs');
    const pass=randomBytes(20).toString('hex');
    run('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=ORBE TEST ONLY',
      '-keyout','/tmp/key.pem','-out','/tmp/test.pem'],{stdio:'ignore'});
    run('openssl',['pkcs12','-export','-inkey','/tmp/key.pem','-in','/tmp/test.pem','-out','/tmp/test.p12','-passout','stdin'],{input:pass+'\n'});
    const tag='evtReabreEvPer';
    const xml='<eSocial xmlns="http://www.esocial.gov.br/schema/evt/evtReabreEvPer/v_S_01_03_00">'+
      '<evtReabreEvPer Id="ID'+'1'.repeat(34)+'"><ideEvento><indApuracao>1</indApuracao><perApur>2026-01</perApur>'+
      '<tpAmb>2</tpAmb><procEmi>1</procEmi><verProc>ORBE-TEST</verProc></ideEvento><ideEmpregador>'+
      '<tpInsc>1</tpInsc><nrInsc>11222333</nrInsc></ideEmpregador></evtReabreEvPer></eSocial>';
    const signed=await new OfficialXmlSigner().signEsocial(xml,read('/tmp/test.p12'),pass,tag);
    write('/tmp/event.xml',signed);
    run('xmlstarlet',['val','--err','--xsd','/xsd/evtReabreEvPer.xsd','/tmp/event.xml']);
    console.log('S-1298 XMLDSig + XSD OK');
    const verifier=new OfficialXmlSignatureVerifier();
    process.env.ORBE_ICP_BRASIL_CA_BUNDLE='/tmp/test.pem';
    const result=await verifier.verify(signed,tag);
    assert.ok(result.verified,result.report.slice(0,350));
    assert.equal((await verifier.verify(signed.replace('ORBE-TEST','CHANGED'),tag)).verified,false);
    console.log('Assinatura de teste verificada. Alteração do evento rejeitada. Certificado efêmero sem validade oficial.');
  })();
}
execFileSync('docker',['run','--rm','-i','--pull=never','--network','none','--read-only','--cap-drop=ALL',
  '--security-opt=no-new-privileges','--memory=256m','--pids-limit=32','--tmpfs','/tmp:rw,noexec,size=32m',
  ...bindings.flatMap(([src,dst])=>['--mount','type=bind,source='+src+',target='+dst+',readonly']),
  'orbe-official-local:validation','node','--input-type=module'],{
    input:'await ('+offline.toString()+')();',stdio:['pipe','inherit','inherit'],timeout:60000,windowsHide:true
});
