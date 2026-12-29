'use client';
import {useEffect,useRef,useState} from 'react';
import {apiRequest,documentBlob} from '@/lib/api';
import {uploadDocument} from '@/lib/documents';
import {SiegSyncPanel} from './sieg-sync';
import {SiegConnect,type Partner} from './sieg-connect';
import {xmlDraft} from '@/lib/xml-draft';
import {useAuth} from '../../providers';
import type {FormData} from '@/lib/department-actions';
import s from './workflow.module.css';

type FileRef={id:string;fileName:string;sha256:string;status:string};
type Page={files:{name:string;base64:string}[];nextSkip:number|null;rejected:number;duplicates:number};
const endpoint='/tenants/current/documents/sieg';
type Props={tenant:string;establishmentId:string;cnpj:string;period:string;add:(docs:FormData[],remote:boolean)=>void;busy:boolean;
  existing:FormData[];saved:string[];lock:(on:boolean)=>void};
export function GedPicker({tenant,establishmentId,cnpj,period,add,busy,existing,saved,lock}:Props){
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

  const [partner,setPartner]=useState<Partner>();
  const [connection,setConnection]=useState(''),[model,setModel]=useState('NFE'),[direction,setDirection]=useState('SAIDA');
  const [skip,setSkip]=useState<number|null>(0),[result,setResult]=useState('');
  async function check(){
    setConnection('Consultando configuração…');
    try{
      const response=await apiRequest<{configured:boolean;partner?:Partner}>(endpoint+'?establishmentId='+establishmentId,
        await auth.getAccessToken(),{tenantId:tenant});
      setPartner(response.partner);
      setConnection(response.configured?'ok':response.partner?'':'SIEG ainda não configurado para esta empresa. Você pode anexar os XMLs acima.');
    }catch(error){setConnection(error instanceof Error?error.message:'Falha ao consultar o SIEG.');}
  }
  function reset(){setSkip(0);setResult('');}
  async function load(selection:(File|FileRef)[],remote=false){
    if((!selection.length&&!remote)||busy||loading)return;
    const request=new AbortController();
    req.current=request;
    setLoading(true);lock(true);report([]);
    const docs:FormData[]=[],errors:string[]=[];
    const keys=new Set([...saved,...existing.map(d=>String(d.documentKey))].filter(Boolean));
    const hashes=new Set(existing.map(d=>d.contentHash).filter(Boolean));
    try{
      if(remote){
        notify('Buscando documentos no SIEG…');
        const data=await apiRequest<Page>(endpoint+'/batch',await auth.getAccessToken(),{tenantId:tenant,method:'POST',
          body:{establishmentId,competence:period,model,direction,skip}});
        if(request.signal.aborted)return;
        selection=data.files.map(({name,base64})=>new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],name,{type:'application/xml'}));
        setResult('Página '+(Number(skip)/50+1)+' · '+data.rejected+' fora dos filtros ou inválido(s) · '+data.duplicates+' repetido(s).'+
          (data.nextSkip===null?' Fim da consulta.':' Há outra página para consultar.'));
        setSkip(data.nextSkip);
        if(!selection.length){notify('Nenhum XML válido nesta página.');return;}
      }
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
      if(docs.length)add(docs,remote);
      choose('');report(errors);
      notify((docs.length?'Rascunho incluído · ':'')+docs.length+' de '+selection.length+
        ' arquivo(s) incluído(s). Confira os itens antes de registrar. O XML original fica no GED.');
    }catch(error){
      notify('');report([error instanceof Error?error.message:'Falha ao importar o lote.']);
    }finally{if(!request.signal.aborted){lock(false);setLoading(false);}}
  }
  return <div className={s.importer}>
    <label className="work-field"><strong>Anexar XMLs</strong>
      <input type="file" accept=".xml,application/xml,text/xml" multiple disabled={loading||busy}
        onChange={e=>{const input=e.currentTarget;void load(Array.from(input.files??[]));input.value='';}}/>
      <small>NF-e, NFC-e, NFS-e, CT-e ou CF-e · uma nota por arquivo, até 10 MB cada. A leitura não valida assinatura ou autorização fiscal.</small>
    </label>
    <div className="inline-form">
      <label className="work-field">XML do escritório<select disabled={loading||busy} value={file} onChange={e=>choose(e.target.value)}>
        <option value="">{files.length?'Usar arquivo do GED':'Sem XML entre os últimos 100 documentos'}</option>
        {files.map(d=><option key={d.id} value={d.id}>{d.fileName} · {d.id.slice(0,8)}</option>)}
      </select></label>
      <button type="button" disabled={!file||loading||busy} onClick={()=>void load(files.filter(d=>d.id===file))}>Ler itens do XML</button>
    </div>
    <details onToggle={e=>{if(e.currentTarget.open)void check();}}>
      <summary>Buscar no SIEG Hub</summary>
      {partner&&<SiegConnect tenant={tenant} establishmentId={establishmentId} partner={partner} disabled={loading||busy}
        reload={async()=>{reset();await check();}}/>}
      <SiegSyncPanel key={tenant+establishmentId+String(connection==='ok')} tenant={tenant} establishmentId={establishmentId} connected={connection==='ok'}/>
      {connection!=='ok'?<p role="status">{connection}</p>:<>
        <p>Emissão em {period} · até 50 XMLs por página e duas consultas por minuto. Para trazer cancelamentos, ative a sincronização automática.</p>
        <div className="inline-form">
          <label className="work-field">Modelo no SIEG<select value={model} disabled={loading||busy}
            onChange={e=>{setModel(e.target.value);reset();}}>
            <option value="NFE">NF-e</option><option value="NFCE">NFC-e</option><option value="NFSE">NFS-e</option><option value="CTE">CT-e</option><option value="CFE">CF-e</option>
          </select></label>
          <label className="work-field">Participação da empresa<select value={direction} disabled={loading||busy}
            onChange={e=>{setDirection(e.target.value);reset();}}>
            <option value="SAIDA">Emitente / prestadora</option><option value="ENTRADA">{model==='CTE'?'Destinatária':'Destinatária / tomadora'}</option>
          </select></label>
          <button type="button" disabled={loading||busy||skip===null} onClick={()=>void load([],true)}>
            {skip?'Buscar próxima página':'Importar do SIEG'}</button>
          {skip!==0&&<button type="button" disabled={loading||busy} onClick={reset}>Voltar ao início</button>}
        </div>
        {result&&<p>{result}</p>}
      </>}
    </details>
    {note&&<p role="status">{note}</p>}
    {!!failures.length&&<ul role="alert">{failures.map((reason,i)=><li key={i}>{reason}</li>)}</ul>}
  </div>;
}
