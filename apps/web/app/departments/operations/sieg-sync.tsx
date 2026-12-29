'use client';
import {useState} from 'react';
import {apiRequest} from '@/lib/api';
import {useAuth} from '../../providers';

const outcome={received:'A conferir',event:'Cancelamento',closed:'Período fechado',review:'Revisar XML',existing:'Já cadastrado'};
type Status={manage:boolean;enabled:boolean;lastAt?:string;nextAt?:string;error?:string;skipped?:number;
  documents:number;cancellations:number;pending:number;
  files:{outcome:keyof typeof outcome;model:string;key:string;source:string;createdAt:string}[]};
const when=(date:string)=>new Date(date).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
const path='/tenants/current/documents/sieg/sync';
export function SiegSyncPanel({tenant,establishmentId,connected}:{tenant:string;establishmentId:string;connected:boolean}){
  const auth=useAuth();
  const [state,set]=useState<Status>();
  const [busy,wait]=useState(false),[message,show]=useState('');
  async function load(enabled?:boolean){
    if(busy)return;
    wait(true);show('');
    try{
      const token=await auth.getAccessToken();
      set(enabled===undefined?await apiRequest<Status>(path+'?establishmentId='+establishmentId,token,{tenantId:tenant}):
        await apiRequest<Status>(path,token,{method:'POST',tenantId:tenant,body:{establishmentId,enabled}}));
    }catch(error){show(error instanceof Error?error.message:'Não foi possível consultar a sincronização.');}
    finally{wait(false);}
  }
  return <details onToggle={e=>{if(e.currentTarget.open)void load();}}>
    <summary>Sincronização automática</summary>
    <p>Busca NF-e, NFC-e, NFS-e, CT-e, CF-e e cancelamentos desta empresa. Começa pelos últimos 30 dias e repete uma hora após cada ciclo. Os documentos ficam para conferência.</p>
    {state&&<>
      <p role="status"><strong>{state.enabled?'Ativada':'Pausada'}</strong>
        {state.lastAt?' · Última consulta em '+when(state.lastAt):' · Nenhuma consulta concluída'}
        {state.enabled&&state.nextAt?' · Próxima tentativa a partir de '+when(state.nextAt):''}</p>
      {state.error&&<p role="alert">{state.error}</p>}
      <p>{state.documents} documentos · {state.cancellations} cancelamentos · {state.pending} XMLs para revisão manual · {state.skipped??0} ocorrências ignoradas</p>
      {!state.manage&&<p>Peça ao gestor do escritório para alterar a sincronização.</p>}
      {!connected&&!state.enabled&&<p>Conecte a empresa ao SIEG para ativar.</p>}
    </>}
    <div className="inline-form">
      {state?.manage&&<button type="button" disabled={busy||(!state.enabled&&!connected)} onClick={()=>void load(!state.enabled)}>
        {state.enabled?'Pausar sincronização':'Ativar sincronização'}</button>}
      <button type="button" disabled={busy} onClick={()=>void load()}>{busy?'Consultando…':'Atualizar situação'}</button>
    </div>
    {message&&<p role="alert">{message}</p>}
    {!!state?.files.length&&<details><summary>Últimos arquivos</summary>
      <ul>{state.files.map(file=><li key={file.source} style={{overflowWrap:'anywhere'}}>
        {when(file.createdAt)} · {file.model} · {outcome[file.outcome]} · {file.key}
      </li>)}</ul></details>}
  </details>;
}
