'use client';
import {useEffect,useRef,useState} from 'react';
import {apiRequest} from '@/lib/api';
import {useAuth} from '../../providers';

export type Partner={connected:boolean;valid:boolean;manage:boolean;expires:string|null};
type Props={tenant:string;establishmentId:string;partner:Partner;disabled:boolean;reload:()=>Promise<void>};
export function SiegConnect({tenant,establishmentId,partner,disabled,reload}:Props){
  const auth=useAuth();
  const [waiting,setWaiting]=useState(false),[message,show]=useState('');
  const active=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>active.current?.(),[]);
  async function post<T>(action:string,details:Record<string,string>={}){
    return apiRequest<T>('/tenants/current/documents/sieg/oauth/'+action,await auth.getAccessToken(),
      {method:'POST',tenantId:tenant,body:{establishmentId,...details}});
  }
  async function connect(){
    const popup=window.open('about:blank','_blank','popup,width=620,height=760');
    if(!popup){show('Permita a abertura da janela da SIEG e tente novamente.');return;}
    popup.opener=null;
    let channel:BroadcastChannel|undefined,timer:number|undefined,ended=false;
    const close=()=>{
      ended=true;channel?.close();window.clearInterval(timer);popup.close();active.current=null;
    };
    active.current=close;
    show('Autorize a leitura na janela da SIEG em até 10 minutos.');setWaiting(true);
    try{
      const {url,origin}=await post<{url:string;origin:string}>('begin');
      if(ended)return;
      const target=new URL(url),state=target.searchParams.get('state');
      if(!state||target.origin!=='https://app.sieg.com'||origin!==location.origin)
        throw Error('Confira o endereço de retorno cadastrado para este site.');
      channel=new BroadcastChannel('orbe-sieg-'+state);
      const deadline=Date.now()+600000;
      timer=window.setInterval(()=>{
        if(popup.closed||Date.now()>deadline){close();show('Conexão interrompida. Tente novamente.');setWaiting(false);}
      },1000);
      channel.onmessage=async event=>{
        if(ended||event.data?.state!==state)return;
        channel?.postMessage('received');close();
        try{
          if(!event.data.temporary)throw Error('Autorização não concedida.');
          show('Confirmando a autorização…');
          await post('complete',{temporary:event.data.temporary,state});
          show('');await reload();
        }catch(error){show(error instanceof Error?error.message:'Falha ao conectar.');}
        finally{setWaiting(false);}
      };
      popup.location.replace(target.href);
    }catch(error){close();show(error instanceof Error?error.message:'Falha ao conectar.');setWaiting(false);}
  }
  async function disconnect(){
    if(!window.confirm('Revogar a autorização SIEG desta empresa? Os documentos já importados serão mantidos.'))return;
    setWaiting(true);
    try{await post('disconnect');show('');await reload();}
    catch(error){show(error instanceof Error?error.message:'Falha ao desconectar.');}
    finally{setWaiting(false);}
  }
  return <div>
    <p>{partner.valid?'Conectado à SIEG · somente leitura.':partner.connected?'Autorização expirada. Reconecte a conta.':'Autorize a leitura de documentos fiscais desta empresa.'}</p>
    {partner.manage?<div className="inline-form">
      {!partner.valid&&<button type="button" disabled={disabled||waiting} onClick={()=>void connect()}>Conectar com SIEG</button>}
      {partner.connected&&<button type="button" disabled={disabled||waiting} onClick={()=>void disconnect()}>Desconectar SIEG</button>}
    </div>:!partner.valid&&<small>Peça a conexão à administração do escritório.</small>}
    {message&&<p role="status">{message}</p>}
  </div>;
}
