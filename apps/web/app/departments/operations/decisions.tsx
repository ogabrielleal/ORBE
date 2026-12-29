'use client';
import {useCallback,useEffect,useState} from 'react';
import {apiRequest} from '@/lib/api';
import {decisionActions,type FormData} from '@/lib/department-actions';
import {codeLabels,type Code} from '@/lib/fiscal-guidance';
import {DetailDialog,Facts,Status,rowClick,type Fact} from '@/components/detail-dialog';
import {useAuth} from '../../providers';
import s from './catalog.module.css';

type Decision={id:string;description:string;conditions:Record<string,string>;before:Record<string,string>;codes:Record<string,string>;alerts:string[];
  basis:string;sourceUrl:string|null;validFrom:string;validTo:string;status:string;createdAt:string;reviewedAt:string|null;
  reviewNote:string|null;endReason:string|null;mine:boolean;number:string|null;model:string};
const states:Record<string,string>={pending:'Aguardando aprovação',active:'Aprovada',rejected:'Rejeitada',replaced:'Substituída',revoked:'Encerrada'};
const day=(value:string)=>value.slice(0,10).split('-').reverse().join('/');
const summary=(codes:Record<string,string>)=>Object.entries(codes).map(([k,v])=>(codeLabels[k as Code]??k)+' '+v).join(' · ');
const changed=(d:Decision)=>Object.entries(d.codes).filter(([k,v])=>d.before[k]!==v);

export function Decisions({company,tenant}:{company:string;tenant:string}){
  const auth=useAuth();
  const [rows,set]=useState<Decision[]>(),[error,warn]=useState(''),[busy,lock]=useState(false),[notice,tell]=useState('');
  const [history,showHistory]=useState(false),[open,select]=useState(''),[note,write]=useState('');
  const {getAccessToken}=auth;
  const load=useCallback(async()=>apiRequest<Decision[]>(decisionActions.list.path+'?'+new URLSearchParams({establishmentId:company}),
    await getAccessToken(),{tenantId:tenant}),[company,tenant,getAccessToken]);
  useEffect(()=>{
    let alive=true;
    load().then(r=>{if(alive)set(r);}).catch(()=>{if(alive)warn('Não foi possível consultar as decisões. Confira suas permissões.');});
    return ()=>{alive=false;};
  },[load]);
  async function send(action:'review'|'end',id:string,body:FormData,done:string){
    lock(true);warn('');tell('');
    try{
      await apiRequest(decisionActions[action].path.replace(':id',id),await getAccessToken(),{method:'POST',tenantId:tenant,body});
      tell(done);select('');write('');
      set(await load());
    }catch(e){warn(e instanceof Error?e.message:'Não foi possível registrar.');}
    finally{lock(false);}
  }
  if(!rows)return <div className={s.panel}>{error?<p role="alert" className={s.notice}>{error}</p>:<p role="status">Carregando decisões…</p>}</div>;
  const current=rows.filter(r=>['pending','active'].includes(r.status)),shown=history?rows:current;
  const row=rows.find(r=>r.id===open),place=shown.findIndex(r=>r.id===open);
  const waiting=rows.filter(r=>r.status==='pending').length;
  const choose=(id:string)=>{select(id);write('');warn('');};
  return <div className={s.panel}>
    <h4>Decisões por produto · {waiting} para aprovar</h4>
    <p>Classificações confirmadas em uma nota e lembradas nas próximas, para o mesmo produto, operação, regime e UF. Só valem depois da aprovação de outra pessoa.</p>
    {notice&&<p role="status" className={s.success}>{notice}</p>}
    {!row&&error&&<p role="alert" className={s.notice}>{error}</p>}
    {!shown.length&&<p>Nenhuma decisão registrada. Ao validar uma nota, abra o item e marque “Lembrar nos próximos documentos”.</p>}
    {shown.map(r=><article key={r.id} className={s.entry+' '+s.pick} onClick={rowClick(()=>choose(r.id))}>
      <div><strong>{r.description}</strong><small>{summary(r.codes)}</small></div>
      <Status text={states[r.status]??r.status}/>
      <button type="button" aria-haspopup="dialog" aria-label={'Conferir decisão de '+r.description} onClick={()=>choose(r.id)}>Conferir</button>
    </article>)}
    {rows.length>current.length&&<div className={s.bar}><button type="button" aria-pressed={history} onClick={()=>showHistory(!history)}>
      {history?'Somente em uso':'Mostrar histórico ('+(rows.length-current.length)+')'}</button></div>}
    {row&&<DetailDialog title={row.description} subtitle={row.model+' '+(row.number??'')+' · registrada em '+day(row.createdAt)} status={states[row.status]} keepOpen
      close={()=>select('')} step={place<0?undefined:{position:place,count:shown.length,move:delta=>{const next=shown[place+delta];if(next)choose(next.id);}}}
      actions={row.status==='pending'?<>
        <button type="button" className="secondary" disabled={busy||!note.trim()} onClick={()=>void send('review',row.id,{decision:'rejected',note},'Decisão rejeitada.')}>Rejeitar</button>
        <button type="button" disabled={busy||row.mine} onClick={()=>void send('review',row.id,{decision:'approved',...(note.trim()?{note}:{})},'Decisão aprovada. As próximas notas já usam esta classificação.')}>Aprovar</button>
      </>:row.status==='active'?<button type="button" className="secondary" disabled={busy||note.trim().length<5} onClick={()=>void send('end',row.id,{reason:note},'Decisão encerrada. O produto volta para revisão.')}>Deixar de usar</button>:undefined}>
      {error&&<p role="alert" className={s.notice}>{error}</p>}
      <Facts items={[
        ...(changed(row).length?changed(row).map(([k,v]):Fact=>({label:codeLabels[k as Code]??k,value:(row.before[k]||'Ausente')+' → '+v})):[{label:'Correções',value:'Nenhuma. Os códigos da nota foram confirmados.'}]),
        {label:'Códigos aprovados',value:summary(row.codes)},
        {label:'Natureza da operação',value:row.conditions.operation??'—'},{label:'Regime',value:row.conditions.regime??'—'},
        {label:'UF de origem e destino',value:(row.conditions.origin||'não informada')+' → '+(row.conditions.destination||'não informada')},
        {label:'Vigência',value:day(row.validFrom)+' a '+day(row.validTo)},
        {label:'Motivo e base legal',value:row.basis},
        ...(row.reviewNote?[{label:'Observação da análise',value:row.reviewNote}]:[]),...(row.endReason?[{label:'Encerramento',value:row.endReason}]:[])
      ]}/>
      {row.sourceUrl&&<p><a href={row.sourceUrl} target="_blank" rel="noreferrer">Abrir fonte ↗</a></p>}
      {row.status==='pending'&&row.mine&&<p className={s.notice}>Você registrou esta decisão. Outra pessoa precisa aprovar.</p>}
      {['pending','active'].includes(row.status)&&<label className={s.search}>{row.status==='pending'?'Observação (obrigatória para rejeitar)':'Motivo para deixar de usar'}
        <input value={note} maxLength={1000} disabled={busy} onChange={e=>write(e.target.value)}/></label>}
    </DetailDialog>}
  </div>;
}
