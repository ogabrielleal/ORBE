'use client';
import {useEffect,useRef,useState} from 'react';
import {apiRequest,documentBlob} from '@/lib/api';
import {xmlDraft} from '@/lib/xml-draft';
import {useAuth} from '../../providers';
import type {FormData} from '@/lib/department-actions';

type FileRef={id:string;fileName:string;sha256:string;status:string};
export function GedPicker({tenant,cnpj,period,add,busy}:{tenant:string;cnpj:string;period:string;add:(d:FormData)=>void;busy:boolean}){
  const auth=useAuth();
  const [files,list]=useState<FileRef[]>([]);
  const [file,choose]=useState('');
  const [loading,setLoading]=useState(false),[note,notify]=useState('');
  const latest=useRef({add,busy});
  useEffect(()=>{latest.current={add,busy};},[add,busy]);
  const req=useRef<AbortController|null>(null);
  useEffect(()=>{
    let alive=true;
    void auth.getAccessToken().then(token=>apiRequest<FileRef[]>('/tenants/current/documents?limit=100',token,{tenantId:tenant}))
      .then(data=>{if(alive)list(data.filter(d=>d.status==='active'&&/\.xml$/i.test(d.fileName)));})
      .catch(()=>{if(alive)notify('Lista indisponível. Informe os dados do documento manualmente.');});
    return ()=>{alive=false;req.current?.abort();};
  },[tenant,auth.getAccessToken]);
  async function load(){
    const selected=files.find(d=>d.id===file);
    if(!selected)return;
    const request=new AbortController();
    req.current=request;
    setLoading(true);notify('');
    try{
      const blob=await documentBlob(file,await auth.getAccessToken(),tenant,request.signal);
      const draft=xmlDraft(await blob.text(),period,cnpj);
      if(request.signal.aborted)return;
      if(latest.current.busy)throw new Error('Aguarde a conclusão da operação e leia o XML novamente.');
      latest.current.add({...draft,sourceDocumentId:selected.id,contentHash:selected.sha256});
      choose('');
      notify('Rascunho incluído. Confira competência, itens, descontos e tributos com o original. Esta leitura não valida a autorização fiscal.');
    }catch(error){
      if(!request.signal.aborted)notify(error instanceof Error?error.message:'Falha ao ler o XML.');
    }finally{if(!request.signal.aborted)setLoading(false);}
  }
  return <div className="ged-picker"><div className="inline-form">
    <label className="work-field">XML do escritório<select disabled={loading||busy} value={file} onChange={e=>{choose(e.target.value);notify('');}}>
      <option value="">{files.length?'Selecione um XML':'Sem XML entre os últimos 100 documentos'}</option>
      {files.map(d=><option key={d.id} value={d.id}>{d.fileName} · {d.id.slice(0,8)}</option>)}
    </select></label>
    <button type="button" disabled={!file||loading||busy} onClick={load}>{loading?'Lendo…':'Ler itens do XML'}</button>
  </div><a href="/operations?view=documents" target="_blank" rel="noreferrer">Abrir Documentos em outra aba ↗</a>
  {note&&<p role="status">{note}</p>}</div>;
}