'use client';
import {useEffect,useRef,useState} from 'react';
import {apiRequest,documentBlob} from '@/lib/api';
import {uploadDocument} from '@/lib/documents';
import {xmlDraft} from '@/lib/xml-draft';
import {useAuth} from '../../providers';
import type {FormData} from '@/lib/department-actions';
import s from './workflow.module.css';

type FileRef={id:string;fileName:string;sha256:string;status:string};
type Props={tenant:string;cnpj:string;period:string;add:(docs:FormData[])=>void;busy:boolean;
  existing:FormData[];saved:string[];lock:(on:boolean)=>void};
export function GedPicker({tenant,cnpj,period,add,busy,existing,saved,lock}:Props){
  const auth=useAuth();
  const [files,list]=useState<FileRef[]>([]);
  const [file,choose]=useState('');
  const [loading,setLoading]=useState(false),[note,notify]=useState('');
  const [failures,report]=useState<string[]>([]);
  const req=useRef<AbortController|null>(null);
  useEffect(()=>{
    let alive=true;
    void auth.getAccessToken().then(token=>apiRequest<FileRef[]>('/tenants/current/documents?limit=100',token,{tenantId:tenant}))
      .then(data=>{if(alive)list(data.filter(d=>d.status==='active'&&/\.xml$/i.test(d.fileName)));})
      .catch(()=>{if(alive)notify('Lista do GED indisponível. Escolha os XMLs no computador.');});
    return ()=>{alive=false;req.current?.abort();};
  },[tenant,auth.getAccessToken]);

  async function load(selection:(File|FileRef)[]){
    if(!selection.length||busy||loading)return;
    const request=new AbortController();
    req.current=request;
    setLoading(true);lock(true);report([]);
    const docs:FormData[]=[],errors:string[]=[];
    const keys=new Set([...saved,...existing.map(d=>String(d.documentKey))].filter(Boolean));
    const hashes=new Set(existing.map(d=>d.contentHash).filter(Boolean));
    try{
      for(const [index,source] of selection.entries()){
        if(request.signal.aborted)return;
        const local=source instanceof File,name=local?source.name:source.fileName;
        notify('Lendo '+(index+1)+' de '+selection.length+' · '+name);
        try{
          if(!/\.xml$/i.test(name))throw Error('Escolha um arquivo XML.');
          if(existing.length+docs.length>=5000)throw Error('Limite do lote atingido.');
          const token=await auth.getAccessToken();
          const blob=local?source:await documentBlob(source.id,token,tenant,request.signal);
          if(!blob.size||blob.size>10485760)throw Error('Arquivo vazio ou maior que 10 MB.');
          const bytes=await blob.arrayBuffer();
          const head=new TextDecoder().decode(bytes.slice(0,150));
          const encoding=/encoding=["'](iso-8859-1|windows-1252)["']/i.test(head)?'windows-1252':'utf-8';
          const draft=xmlDraft(new TextDecoder(encoding,{fatal:true}).decode(bytes),period,cnpj);
          const key=String(draft.documentKey);
          if(key&&keys.has(key))throw Error('Chave já cadastrada ou presente no lote.');
          const hash=local?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join(''):source.sha256;
          if(hashes.has(hash))throw Error('Este arquivo já está no lote.');
          if(request.signal.aborted)return;
          const ref=local?await uploadDocument(source,token,tenant,'FISCAL'):source;
          if(ref.sha256&&ref.sha256!==hash)throw Error('O conteúdo diverge do arquivo armazenado.');
          docs.push({...draft,sourceDocumentId:ref.id,contentHash:hash});
          hashes.add(hash);if(key)keys.add(key);
        }catch(error){errors.push(name+' · '+(error instanceof Error?error.message:'Falha na leitura.'));}
      }
      if(request.signal.aborted)return;
      if(docs.length)add(docs);
      choose('');report(errors);
      notify((docs.length?'Rascunho incluído · ':'')+docs.length+' de '+selection.length+
        ' arquivo(s) incluído(s). Confira os itens antes de registrar. O XML original fica no GED.');
    }finally{if(!request.signal.aborted){lock(false);setLoading(false);}}
  }
  return <div className={s.importer}>
    <label className="work-field"><strong>Anexar XMLs</strong>
      <input type="file" accept=".xml,application/xml,text/xml" multiple disabled={loading||busy}
        onChange={e=>{const input=e.currentTarget;void load(Array.from(input.files??[]));input.value='';}}/>
      <small>NF-e, NFC-e ou NFS-e · uma nota por arquivo, até 10 MB cada. A leitura não valida assinatura ou autorização fiscal.</small>
    </label>
    <div className="inline-form">
      <label className="work-field">XML do escritório<select disabled={loading||busy} value={file} onChange={e=>choose(e.target.value)}>
        <option value="">{files.length?'Usar arquivo do GED':'Sem XML entre os últimos 100 documentos'}</option>
        {files.map(d=><option key={d.id} value={d.id}>{d.fileName} · {d.id.slice(0,8)}</option>)}
      </select></label>
      <button type="button" disabled={!file||loading||busy} onClick={()=>void load(files.filter(d=>d.id===file))}>Ler itens do XML</button>
    </div>
    {note&&<p role="status">{note}</p>}
    {!!failures.length&&<ul role="alert">{failures.map((reason,i)=><li key={i}>{reason}</li>)}</ul>}
  </div>;
}
