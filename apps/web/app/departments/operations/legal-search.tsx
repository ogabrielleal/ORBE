'use client';
import {useRef,useState,type FormEvent} from 'react';
import {apiRequest} from '@/lib/api';
import {brDate as date} from '@/lib/dates';
import {stateNames} from '@/lib/choices';
import {refusals} from '@/lib/monitoring';
import {useAuth} from '../../providers';
import s from './catalog.module.css';

type Found={id:string;label:string;context:string;content:string;title:string;url:string;status:string;collectedAt:string;effectiveFrom:string|null;strong:boolean};
type Answer={status:'answered'|'refused';reason?:string;answer?:string;cached?:boolean;citations:{label:string;title:string;url:string;quote:string}[]};
/** Laws by question, state and date. The AI only appears after the approval and never fills a field. */
export function LegalSearch({day,state='',tenant,regime}:{day:string;state?:string;tenant:string;regime?:string}){
  const auth=useAuth(),[question,ask]=useState(''),[uf,choose]=useState(state),[on,setDay]=useState(day);
  const [result,set]=useState<{ai:boolean;results:Found[]}>(),[answer,reply]=useState<Answer>(),[busy,lock]=useState(''),[error,fail]=useState('');
  const turn=useRef(0);
  const change=(run:()=>void)=>{turn.current++;run();set(undefined);reply(undefined);};
  async function run(kind:'search'|'ai',work:(token:string)=>Promise<()=>void>){
    const current=++turn.current;
    lock(kind);fail('');
    // The answer is shown only while the question, the state and the date are the same.
    try{const show=await work(await auth.getAccessToken());if(current===turn.current)show();}catch(e){if(current===turn.current)fail(e instanceof Error?e.message:'Não foi possível consultar.');}
    finally{lock('');}
  }
  function search(event:FormEvent){
    event.preventDefault();
    const params=new URLSearchParams({q:question.trim(),day:on});
    if(uf)params.set('state',uf);
    reply(undefined);
    void run('search',async token=>{const found=await apiRequest<{ai:boolean;results:Found[]}>('/tenants/current/legal/search?'+params,token,{tenantId:tenant});return()=>set(found);});
  }
  const consult=()=>run('ai',async token=>{const said=await apiRequest<Answer>('/legal/ask',token,{method:'POST',tenantId:tenant,
    body:{question:question.trim(),day:on,state:uf||undefined,regime:['SIMPLES','PRESUMIDO','REAL'].includes(regime??'')?regime:undefined}});return()=>reply(said);});
  const strong=result?.results.filter(r=>r.strong)??[],weak=result?.results.filter(r=>!r.strong)??[];
  return <section className={s.panel} aria-label="Legislação">
    <form onSubmit={search}>
      <label className={s.search}>O que você quer saber?
        <input type="search" value={question} minLength={3} maxLength={500} required placeholder="Ex. alíquota mínima do ISS ou art. 47 da LC 214" onChange={e=>change(()=>ask(e.target.value))}/></label>
      <div className={s.rates+' '+s.filters}>
        <label>Estado<select value={uf} onChange={e=>change(()=>choose(e.target.value))}><option value="">Só leis federais</option>
          {Object.entries(stateNames).map(([code,name])=><option key={code} value={code}>{code} · {name}</option>)}</select></label>
        <label>Data da operação<input type="date" required value={on} onChange={e=>change(()=>setDay(e.target.value))}/></label>
        <button type="submit" disabled={!!busy||question.trim().length<3}>{busy==='search'?'Buscando…':'Buscar'}</button>
      </div>
    </form>
    {error&&<p role="alert" className={s.notice}>{error}</p>}
    {result&&<>
      {result.ai&&!!strong.length&&<div className={s.bar}><button type="button" disabled={!!busy} onClick={()=>void consult()}>{busy==='ai'?'Consultando…':'Resumir com IA'}</button>
        <span>Usa só textos aprovados. Não escreva dados de clientes.</span></div>}
      {answer&&(answer.status==='answered'?<div className={s.answer} role="status"><h4>Resposta da IA, para conferência</h4><p>{answer.answer}</p>
        {answer.citations.map((c,i)=><blockquote key={i}>“{c.quote}”<small><a href={c.url} target="_blank" rel="noreferrer">{c.title} · {c.label} ↗</a></small></blockquote>)}
        <small>Confira as citações. A resposta não altera cálculo nem documento.</small></div>
        :<p className={s.notice} role="status">{refusals[answer.reason??'']??'A IA não respondeu.'}</p>)}
      <p role="status">{strong.length?strong.length+(strong.length===1?' trecho encontrado':' trechos encontrados'):'Nenhum trecho responde com segurança. Tente os termos da lei ou o número do artigo.'}</p>
      {strong.map((r,i)=><Passage key={r.id} item={r} open={!i}/>)}
      {!!weak.length&&<details className={s.draft}><summary>Trechos menos relacionados ({weak.length})</summary>{weak.map(r=><Passage key={r.id} item={r}/>)}</details>}
    </>}
    <p>A busca cobre as normas cadastradas em Tecnologia. Para o ISS, escreva o nome da cidade: a lei municipal só aparece quando a cidade é citada. Há cinco cidades da Bahia e São Paulo capital.</p>
  </section>;
}
function Passage({item,open}:{item:Found;open?:boolean}){
  // Second line of the context: chapter and section, or the beginning of the article when it is divided in parts.
  const section=item.context.split('\n')[1];
  return <details className={s.passage} open={open}>
    <summary><b>{item.label}</b>{item.title}{item.status==='draft'&&<span>texto ainda não conferido</span>}</summary>
    {section&&!item.content.startsWith(section)&&<p><small>{section}</small></p>}
    <p>{item.content}</p>
    <small>Lido em {date(item.collectedAt)}{item.effectiveFrom?' · vale desde '+date(item.effectiveFrom):''} · <a href={item.url} target="_blank" rel="noreferrer">Página oficial ↗</a></small>
  </details>;
}
