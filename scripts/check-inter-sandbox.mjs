// Explicit test only. No ORBE database, production URL or production Pix key.
import {readFile} from 'node:fs/promises';
import {request} from 'node:https';
import {randomBytes} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {resolve} from 'node:path';
const config=process.argv.find(arg=>arg.startsWith('--config='));
if(config){
  const {parseEnv}=await import('node:util');
  const values=parseEnv(await readFile(resolve(config.slice(9)),'utf8'));
  if(values.ORBE_INTER_MODE!=='sandbox')throw Error('O arquivo deve indicar o ambiente sandbox.');
  for(const key of ['MODE','CLIENT_ID','CLIENT_SECRET','CERT_FILE','KEY_FILE','SANDBOX_KEY','ACCOUNT','MERCHANT_NAME','MERCHANT_CITY']){
    const name='ORBE_INTER_'+key;
    process.env[name]=values[name]??'';
  }
}
process.chdir(resolve(import.meta.dirname,'../apps/api'));
process.loadEnvFile(resolve(import.meta.dirname,'../.env'));
delete process.env.ORBE_INTER_SETTINGS_FILE;
if(process.argv.includes('--saved')){
  if(config) throw Error('Escolha arquivo ou --saved.');
  const {savedEnvironment}=await import('../apps/api/dist/config/integration-settings.js');
  Object.assign(process.env,savedEnvironment('sandbox'));
}
const {InterPix,inspectCharge}=await import('../apps/api/dist/saas/inter-pix.js');
const bank=new InterPix();
const env=process.env;
if(bank.mode!=='sandbox'||!bank.ready||bank.key===env.ORBE_INTER_PIX_KEY){
  console.error('Teste bloqueado. Configure o ambiente sandbox, as credenciais, o recebedor e uma chave exclusiva de teste.');
  process.exitCode=2;
}else{
  try{
    const cert=await readFile(env.ORBE_INTER_CERT_FILE),key=await readFile(env.ORBE_INTER_KEY_FILE);
    const send=(path,data,token)=>new Promise((accept,reject)=>{
      const req=request({method:'POST',hostname:'cdpj-sandbox.partners.uatinter.co',path,cert,key,
        agent:false,minVersion:'TLSv1.2',rejectUnauthorized:true,signal:AbortSignal.timeout(12000),
        headers:{'Content-Type':token?'application/json':'application/x-www-form-urlencoded',
          ...(token?{Authorization:'Bearer '+token}:{}),
          ...(token&&env.ORBE_INTER_ACCOUNT?{'x-conta-corrente':env.ORBE_INTER_ACCOUNT}:{})}},res=>{
          let text='';res.setEncoding('utf8');res.on('error',reject);
          res.on('data',chunk=>{text+=chunk;if(text.length>65536)res.destroy(new Error());});
          res.on('end',()=>{
            if(!res.statusCode||res.statusCode<200||res.statusCode>=300)return reject(new Error('Inter HTTP '+res.statusCode));
            if(token)return accept(null);
            try{accept(JSON.parse(text).access_token);}catch{reject(new Error());}
          });
        });
      req.on('error',reject);req.end(data);
    });
    const order={environment:'sandbox',txid:randomBytes(16).toString('hex'),created_at:new Date(),
      amount_cents:100,legal_name:'ORBE TESTE DE HOMOLOGACAO',cnpj:'11222333000181'};
    const result=inspectCharge(order,await bank.charge(order,true),bank.key);
    if(result.state!=='pending')throw new Error();
    console.log('Cobrança de teste criada. QR Code válido.');
    if(process.argv.includes('--simulate')){
      const token=await send('/oauth/v2/token',new URLSearchParams({grant_type:'client_credentials',scope:'pix.write',
        client_id:env.ORBE_INTER_CLIENT_ID,client_secret:env.ORBE_INTER_CLIENT_SECRET}).toString());
      if(!token)throw new Error();
      await send('/pix/v2/sandbox/cob/pagamento',JSON.stringify({qrCode:result.code,valor:1}),token);
      let confirmed=false;
      for(let i=0;i<4&&!confirmed;i++){
        await wait(9000);
        const check=inspectCharge(order,await bank.charge(order),bank.key);
        confirmed=check.state==='paid';
      }
      if(!confirmed)throw new Error();
      console.log('Recebimento de teste confirmado. Nenhum acesso ou fatura real criado.');
    }
  }catch(error){
    console.error(/^Inter HTTP \d{3}$/.test(error.message)?error.message:'Não foi possível confirmar o teste no Inter.');
    process.exitCode=1;
  }
}
