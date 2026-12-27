// Explicit opt-in, read-only connectivity test. No client certificate, payload, redirect or production endpoint.
import {GovernmentTransport} from '../../apps/api/dist/official/government-transport.js';

const urls=[
  'https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/enviarloteeventos/WsEnviarLoteEventos.svc?wsdl',
  'https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/consultarloteeventos/WsConsultarLoteEventos.svc?wsdl',
  'https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional/docs/index'
];
process.env.ORBE_GOVERNMENT_ALLOWED_HOSTS=urls.map(s=>new URL(s).hostname).join(',');
const transport=new GovernmentTransport();
for(const url of urls){
  try{
    const {status}=await transport.request({url,method:'GET',timeoutMs:10000});
    console.log('GET',url,'HTTP',status);
    if(status<200||status>=300)process.exitCode=1;
  }catch(error){
    console.error('GET',url,error.code??error.message);
    process.exitCode=1;
  }
}
console.log('Consulta pública sem certificado. Nenhuma transmissão ou confirmação de aceite.');
