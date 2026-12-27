// Change only the signup realm, independently from the ERP notification queue.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const nodemailer=createRequire(resolve(root,'apps/api/package.json'))('nodemailer');
const args=process.argv.slice(2);
const file=args.find(a=>!a.startsWith('--'));
const env={...parseEnv(readFileSync(resolve(root,'.env'),'utf8')),...process.env,
  ...(file?parseEnv(readFileSync(resolve(file),'utf8')):{})};
if(args.includes('--saved')){
  if(file) throw Error('Escolha arquivo ou --saved.');
  const {savedEnvironment}=await import('../apps/api/dist/config/integration-settings.js');
  process.loadEnvFile(resolve(root,'.env'));
  Object.assign(env,savedEnvironment('smtp'));
}
const keys=['HOST','PORT','USER','PASSWORD','FROM'];
const missing=keys.map(k=>'ORBE_SMTP_'+k).filter(k=>!env[k]?.trim());
if(missing.length){
  console.error('Falta configurar '+missing.join(', ')+'. O provedor atual foi preservado.');
  process.exitCode=2;
}else{
  const {ORBE_SMTP_HOST:host,ORBE_SMTP_PORT:port,ORBE_SMTP_USER:user,ORBE_SMTP_PASSWORD:password,ORBE_SMTP_FROM:from}=env;
  const ssl=port==='465';
  if(!['465','587'].includes(port)||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(host)||
     !/^[^\s<>@]+@[^\s<>@]+\.[a-z]{2,}$/i.test(from)||/\.(invalid|test|localhost)$/i.test(from))
    throw Error('Confira o remetente, o servidor e a porta SMTP 465 ou 587.');
  const transport=nodemailer.createTransport({host,port:Number(port),secure:ssl,requireTLS:!ssl,
    auth:{user,pass:password},tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},
    connectionTimeout:12000,greetingTimeout:12000,socketTimeout:20000});
  try{
    await transport.verify();
    if(args.includes('--send-test')){
      const to=env.ORBE_SMTP_TEST_TO;
      if(!to||!/^[^\s<>@,;]+@[^\s<>@,;]+\.[a-z]{2,}$/i.test(to)) throw Error();
      await transport.sendMail({from,to,subject:'ORBE · Teste de cadastro',text:'Teste de envio SMTP para confirmação de cadastro no ORBE.'});
    }
  }
  catch{throw Error('Confira servidor, autenticação SMTP e destinatário de teste. O provedor foi preservado.');}
  finally{transport.close();}
  console.log(args.includes('--send-test')?'O servidor aceitou o e-mail de teste. Confira a caixa de entrada.':'Autenticação SMTP com TLS confirmada. Nenhuma mensagem enviada.');
  if(args.includes('--apply')){
    const url='http://127.0.0.1:8080',realm=url+'/admin/realms/orbe';
    const token=await fetch(url+'/realms/master/protocol/openid-connect/token',{method:'POST',redirect:'error',
      body:new URLSearchParams({client_id:'admin-cli',grant_type:'password',username:env.KC_BOOTSTRAP_ADMIN_USERNAME||'admin',
        password:env.KC_BOOTSTRAP_ADMIN_PASSWORD})});
    if(!token.ok)throw Error('Falha na autenticação administrativa local.');
    const headers={Authorization:'Bearer '+(await token.json()).access_token,'Content-Type':'application/json'};
    const get=async()=>{const r=await fetch(realm,{headers,redirect:'error'});if(!r.ok)throw Error('Realm indisponível');return r.json();};
    const current=await get();
    if(!current.registrationAllowed||!current.verifyEmail)throw Error('Cadastro ou confirmação de e-mail desativado.');
    if(current.smtpServer?.host&&current.smtpServer.host!=='orbe-mailpit')throw Error('Já existe um provedor externo configurado.');
    const smtpServer={host,port,user,password,from,fromDisplayName:'ORBE',auth:'true',ssl:String(ssl),starttls:String(!ssl)};
    const update=async smtpServer=>{
      const result=await fetch(realm,{method:'PUT',headers,redirect:'error',body:JSON.stringify({smtpServer})});
      if(!result.ok)throw Error('Falha ao gravar SMTP no Keycloak.');
    };
    await update(smtpServer);
    try{
      const saved=await get();
      for(const k of ['host','port','from','auth','ssl','starttls','user'])
        if(saved.smtpServer[k]!==smtpServer[k])throw Error('Configuração divergente.');
    }catch{
      await update(current.smtpServer??{});
      throw Error('Não foi possível conferir o SMTP. Configuração anterior restaurada.');
    }
    console.log('SMTP gravado no cadastro local. A entrega ainda precisa ser confirmada pelo destinatário.');
  }
}

