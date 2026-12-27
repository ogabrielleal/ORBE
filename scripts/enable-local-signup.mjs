// Configure only the local development realm. Never replace an existing SMTP provider.
import {resolve} from 'node:path';
process.loadEnvFile(resolve(import.meta.dirname,'../.env'));
const host='http://127.0.0.1:8080';
const realm=host+'/admin/realms/orbe';
const token=await fetch(host+'/realms/master/protocol/openid-connect/token',{method:'POST',redirect:'error',
  body:new URLSearchParams({client_id:'admin-cli',grant_type:'password',username:process.env.KC_BOOTSTRAP_ADMIN_USERNAME||'admin',
    password:process.env.KC_BOOTSTRAP_ADMIN_PASSWORD})});
if(!token.ok)throw Error('Administração local indisponível '+token.status);
const headers={Authorization:'Bearer '+(await token.json()).access_token,'Content-Type':'application/json'};
const get=async()=>{const r=await fetch(realm,{headers,redirect:'error'});if(!r.ok)throw Error('Realm indisponível');return r.json();};
const current=await get();
const settings={registrationAllowed:true,verifyEmail:true,duplicateEmailsAllowed:false,registrationEmailAsUsername:true};
if(!current.smtpServer?.host){
  const mail=await fetch('http://127.0.0.1:8025/api/v1/messages',{redirect:'error'});
  if(mail.status!==401)throw Error('Configure primeiro a caixa local protegida.');
  settings.smtpServer={host:'orbe-mailpit',port:'1025',from:'cadastro@orbe.test',fromDisplayName:'ORBE local',ssl:'false',starttls:'false',auth:'false'};
}
const updated=await fetch(realm,{method:'PUT',headers,redirect:'error',body:JSON.stringify(settings)});
if(!updated.ok)throw Error('Falha ao habilitar cadastro '+updated.status);
const saved=await get();
if(!saved.registrationAllowed||!saved.verifyEmail||!saved.smtpServer?.host)throw Error('Configuração incompleta.');
console.log('Cadastro e verificação de e-mail habilitados.');
