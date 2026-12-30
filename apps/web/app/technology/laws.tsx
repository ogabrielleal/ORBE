'use client';
import {useCallback,useEffect,useState} from 'react';
import {RecordTable} from '@/components/record-list';
import {DetailDialog,Facts} from '@/components/detail-dialog';
import {useAuth} from '@/components/auth-provider';
import {apiRequest} from '@/lib/api';
import {stateNames} from '@/lib/choices';
import {checkText,count,lawStatus,moment,type LawSource} from '@/lib/monitoring';
import s from './monitoring.module.css';

type Version={id:string;number:number;status:string;note:string|null;passages:{label:string;content:string}[];changes:{label:string;change:'added'|'removed'|'changed'}[]|null};
const root='/platform/technology/legal/',changes={added:'incluído',removed:'retirado',changed:'alterado'};
const where=(code:string)=>code==='BR'?'Federal':stateNames[code]??code;
const day=(value:string|null)=>value?value.slice(0,10).split('-').reverse().join('/'):'';
export function LawsPanel(){
  const auth=useAuth(),[rows,set]=useState<LawSource[]>(),[open,show]=useState(''),[error,fail]=useState(''),[message,notify]=useState(''),[busy,lock]=useState(false);
  const call=useCallback(async<T,>(path:string,body?:unknown)=>apiRequest<T>(path,await auth.getAccessToken(),body===undefined?{}:{method:'POST',body}),[auth.getAccessToken]);
  const load=useCallback(async()=>{
    try{set(await call<LawSource[]>('/platform/technology/legal'));}
    catch(e){fail(e instanceof Error?e.message:'Não foi possível carregar as normas.');}
  },[call]);
  useEffect(()=>{void load();},[load]);
  async function act(run:()=>Promise<string>){
    lock(true);fail('');notify('');
    try{notify(await run());}catch(e){fail(e instanceof Error?e.message:'Não foi possível concluir.');}
    finally{await load();lock(false);}
  }
  const collect=(source:LawSource)=>act(async()=>{
    const {result}=await call<{result:string}>(root+'sources/'+source.id+'/collect',{});
    return result==='same'?source.title+': o texto oficial não mudou.':source.title+': há um texto novo para conferir.';
  });
  const selected=rows?.find(r=>r.id===open),pending=rows?.filter(r=>r.status==='draft').length??0;
  return <section className="management-card"><h2>Legislação</h2>
    <p>Textos lidos nas páginas oficiais. A IA só usa os aprovados. A busca do Fiscal mostra também os que aguardam conferência, com aviso.</p>
    {error&&<div className="management-alert error" role="alert">{error}</div>}{message&&<div className="management-alert success" role="status">{message}</div>}
    {!rows?!error&&<p role="status">Carregando normas…</p>:<>
      {!!pending&&<p><strong>{pending}</strong> {pending===1?'texto aguarda':'textos aguardam'} conferência.</p>}
      <RecordTable name="normas" rows={rows} empty="Nenhuma norma cadastrada. Rode a carga descrita no guia de IA e monitoramento." columns={[
        {label:'Norma',text:r=>r.title},{label:'Abrangência',text:r=>where(r.jurisdiction)},{label:'Tributos',text:r=>r.topics.join(', ')},
        {label:'Verificada em',text:r=>moment(r.checkedAt),sort:r=>r.checkedAt??''},{label:'Situação',text:lawStatus}]}
        actions={r=><button type="button" onClick={()=>{notify('');fail('');show(r.id);}}>Conferir</button>}/>
    </>}
    {selected&&<Review key={selected.id} source={selected} busy={busy} error={error} message={message} call={call} close={()=>show('')} collect={()=>void collect(selected)}
      decide={body=>void act(async()=>{await call(root+'versions/'+selected.versionId+'/review',body);return selected.title+(body.decision==='approve'?': texto aprovado.':': texto rejeitado.');})}/>}
  </section>;
}

type Decision={decision:'approve'|'reject';effectiveFrom?:string;note?:string};
function Review({source,busy,error,message,call,close,collect,decide}:{source:LawSource;busy:boolean;error:string;message:string;call:<T>(path:string,body?:unknown)=>Promise<T>;close:()=>void;collect:()=>void;decide:(body:Decision)=>void}){
  const [version,set]=useState<Version>(),[failed,fail]=useState(false),[query,filter]=useState(''),[from,start]=useState(''),[note,write]=useState('');
  useEffect(()=>{
    let alive=true;
    set(undefined);fail(false);
    if(source.versionId)call<Version>(root+'versions/'+source.versionId).then(v=>{if(alive)set(v);}).catch(()=>{if(alive)fail(true);});
    return ()=>{alive=false;};
  },[source.versionId,call]);
  const draft=source.status==='draft',words=query.toLowerCase().split(/\s+/).filter(Boolean);
  const found=version?.passages.filter(p=>words.every(w=>(p.label+' '+p.content).toLowerCase().includes(w)))??[];
  return <DetailDialog title={source.title} subtitle={where(source.jurisdiction)} status={lawStatus(source)} close={close} keepOpen
    actions={<>{draft&&<><button type="button" disabled={busy||!version} onClick={()=>decide({decision:'approve',effectiveFrom:from||undefined,note:note||undefined})}>Aprovar texto</button>
        <button type="button" disabled={busy||!note.trim()} title={note.trim()?undefined:'Informe o motivo na observação'} onClick={()=>decide({decision:'reject',note})}>Rejeitar</button></>}
      <button type="button" disabled={busy} onClick={collect}>{busy?'Aguarde…':'Verificar agora'}</button></>}>
    <div className={s.review}>
      {error&&<div className="management-alert error" role="alert">{error}</div>}{message&&<div className="management-alert success" role="status">{message}</div>}
      <Facts items={[{label:'Página oficial',value:<a href={source.url} target="_blank" rel="noreferrer">Abrir ↗</a>},
        {label:'Última verificação',value:moment(source.checkedAt)+' · '+checkText(source)},
        {label:'Texto lido em',value:moment(source.collectedAt)},{label:'Tamanho',value:source.characters?count(source.characters)+' caracteres':'—'},
        ...(source.effectiveFrom?[{label:'Vale a partir de',value:day(source.effectiveFrom)}]:[]),...(version?.note?[{label:'Observação',value:version.note}]:[])]}/>
      {draft&&<>
        <p>Compare com a página oficial, principalmente os artigos usados nos cálculos. A leitura automática pode perder tabelas e imagens.</p>
        <div className={s.fields}>
          <label>Vale a partir de (opcional)<input type="date" value={from} onChange={e=>start(e.target.value)}/></label>
          <label>Observação<input value={note} maxLength={1000} placeholder="Obrigatória para rejeitar" onChange={e=>write(e.target.value)}/></label>
        </div></>}
      {failed&&<p role="alert">Não foi possível abrir o texto.</p>}
      {!!source.versionId&&!version&&!failed&&<p role="status">Abrindo o texto…</p>}
      {version?.changes&&draft&&<><h3>O que mudou em relação ao texto aprovado ({version.changes.length})</h3>
        <ul className={s.changes}>{version.changes.map((c,i)=><li key={i}>{c.label} · {changes[c.change]}</li>)}</ul></>}
      {version&&<div className={s.passages}><h3>Texto ({count(version.passages.length)} trechos)</h3>
        <label>Buscar no texto<input type="search" value={query} placeholder="Artigo ou palavra" onChange={e=>filter(e.target.value)}/></label>
        {found.slice(0,20).map((p,i)=><details key={p.label+i} open={!!query&&found.length<4}><summary>{p.label}</summary><p>{p.content}</p></details>)}
        <small>{!found.length?'Nada encontrado.':found.length>20?'Mostrando 20 de '+count(found.length)+'. Use a busca para ver os demais.':''}</small></div>}
    </div>
  </DetailDialog>;
}
