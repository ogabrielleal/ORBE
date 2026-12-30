'use client';
import {useCallback,useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {RecordTable} from '@/components/record-list';
import {Status} from '@/components/detail-dialog';
import {useAuth} from '@/components/auth-provider';
import {apiRequest} from '@/lib/api';
import {ceiling,componentStatus,count,moment,routine,screenName,segments,share,time,usd,waiting,type Measure,type Overview,type Point} from '@/lib/monitoring';
import s from './monitoring.module.css';

const periods:[string,string][]=[['1','1 hora'],['24','24 horas'],['168','7 dias']];
export function MonitoringPanel(){
  const auth=useAuth(),[hours,choose]=useState('24'),[data,set]=useState<Overview>(),[error,fail]=useState(''),[busy,lock]=useState(false);
  const revision=useRef(0);
  const load=useCallback(async()=>{
    const current=++revision.current;
    try{
      const found=await apiRequest<Overview>('/platform/technology/monitoring?hours='+hours,await auth.getAccessToken());
      if(current===revision.current){set(found);fail('');}
    }catch(e){if(current===revision.current)fail(e instanceof Error?e.message:'Não foi possível carregar o monitoramento.');}
  },[auth.getAccessToken,hours]);
  useEffect(()=>{
    void load();
    const timer=setInterval(()=>{if(!document.hidden)void load();},60_000);
    return ()=>clearInterval(timer);
  },[load]);
  async function seen(id:string){
    lock(true);
    try{await apiRequest('/platform/technology/monitoring/alerts/'+id+'/acknowledge',await auth.getAccessToken(),{method:'POST'});await load();}
    catch(e){fail(e instanceof Error?e.message:'Não foi possível marcar o alerta.');}
    finally{lock(false);}
  }
  const total=data?.summary,open=data?.alerts.filter(a=>!a.resolvedAt)??[],cost=data?.ai.reduce((n,r)=>n+r.costUsd,0)??0;
  return <div className={s.area}>
    <div className={s.tools}>
      <div role="group" aria-label="Período">{periods.map(([key,label])=><button key={key} type="button" aria-pressed={hours===key} onClick={()=>choose(key)}>{label}</button>)}</div>
      <span role="status">{data?'Serviços conferidos em '+moment(data.checkedAt):'Carregando…'}</span>
    </div>
    {error&&<div className="management-alert error" role="alert">{error}</div>}
    {data&&<>
      <section className={'management-kpis '+s.totals} aria-label="Resumo">
        <div><small>Tempo de 95% das chamadas</small><strong>{total?time(total.p95):'—'}</strong></div>
        <div><small>Chamadas à API</small><strong>{count(total?.requests??0)}</strong></div>
        <div><small>Falhas do sistema</small><strong>{total?share(total.failed,total.requests):'—'}</strong></div>
        <div><small>Alertas abertos</small><strong>{open.length}</strong></div>
        <div><small>Custo da IA</small><strong>{usd(cost)}</strong></div>
      </section>
      <section className="management-card"><h2>Alertas</h2>
        <RecordTable name="alertas" rows={data.alerts} empty="Nenhum alerta nos últimos 7 dias." columns={[
          {label:'Alerta',text:a=>a.message},
          {label:'Aberto em',text:a=>moment(a.openedAt),sort:a=>a.openedAt},
          {label:'Situação',text:a=>a.resolvedAt?'Resolvido':a.acknowledgedAt?'Em andamento':a.severity==='critical'?'Crítico':'Aberto'},
          {label:'Resolvido em',text:a=>moment(a.resolvedAt),detail:true},{label:'Visto em',text:a=>moment(a.acknowledgedAt),detail:true}
        ]} actions={a=>!a.resolvedAt&&!a.acknowledgedAt?<button type="button" disabled={busy} onClick={()=>void seen(a.id)}>Marcar como visto</button>:null}/>
      </section>
      <section className="management-card"><h2>Tempo de resposta da API</h2>
        <p>95% das chamadas terminaram dentro deste tempo.</p>
        <TimeChart points={data.series} hours={data.hours}/>
      </section>
      <div className={s.pair}>
        <section className="management-card"><h2>Serviços</h2><ul className={s.states}>{data.components.map(c=><li key={c.code}>
          <span><b>{c.name}</b><small>{[c.detail,c.latency===null?'':time(c.latency)].filter(Boolean).join(' · ')||'Respondendo'}</small></span>
          <Status text={componentStatus[c.status]}/></li>)}</ul>
          {!data.components.length&&<p>A primeira conferência ocorre um minuto depois que a API inicia.</p>}</section>
        <section className="management-card"><h2>Filas</h2><ul className={s.states}>{data.queues.map(q=><li key={q.code}>
          <span><b>{q.name}</b><small>{q.pending?count(q.pending)+' na fila, o mais antigo há '+waiting(q.oldest):'Nada na fila'}</small></span>
          <Status text={q.failed?count(q.failed)+' com falha':q.pending?'Aguardando':'Em dia'}/></li>)}</ul></section>
      </div>
      <Times title="Rotas mais lentas" name="rotas" label="Rota" rows={data.routes} empty="Nenhuma chamada no período."/>
      <Times title="Consultas lentas ao banco" name="consultas ao banco" label="Consulta" rows={data.sql} database
        empty="Nenhuma consulta passou de 200 ms no período."/>
      <Times title="Tempo sentido nas telas" name="telas" label="Tela" rows={data.web.map(r=>({...r,name:screenName(r.name)}))} browser
        empty="Os navegadores enviam os tempos depois de um minuto de uso."/>
      <Times title="Uso por escritório" name="escritórios" label="Escritório" rows={data.offices} empty="Nenhuma chamada de escritório no período."/>
      <section className="management-card"><h2>Inteligência artificial</h2>
        <RecordTable name="uso da inteligência artificial" rows={data.ai} empty="Nenhuma chamada no período. A IA está desligada até a validação de Segurança, Jurídico e Compliance." columns={[
          {label:'Escritório',text:r=>r.office},{label:'Rotina',text:r=>routine(r.routine)},
          {label:'Chamadas',text:r=>count(r.calls),sort:r=>r.calls},{label:'Custo',text:r=>usd(r.costUsd),sort:r=>r.costUsd},
          {label:'Respostas repetidas, sem custo',text:r=>count(r.cached),detail:true},{label:'Recusadas pela proteção',text:r=>count(r.refused),detail:true},
          {label:'Falhas do modelo',text:r=>count(r.failed),detail:true},{label:'Tokens enviados',text:r=>count(r.inputTokens),detail:true},
          {label:'Tokens recebidos',text:r=>count(r.outputTokens),detail:true},{label:'Tempo médio',text:r=>time(r.average),detail:true}]}/>
      </section>
    </>}
  </div>;
}

function Times({title,name,label,rows,empty,database,browser}:{title:string;name:string;label:string;rows:Measure[];empty:string;database?:boolean;browser?:boolean}){
  return <section className="management-card"><h2>{title}</h2>
    <RecordTable name={name} rows={rows} empty={empty} titleOf={r=>r.name.length>70?r.name.slice(0,67)+'…':r.name} columns={[
      {label,text:r=>r.name,render:r=><span className={database?s.code:undefined}>{r.name}</span>},
      {label:'95% em até',text:r=>time(r.p95),sort:r=>r.p95},
      {label:database||browser?'Medições':'Chamadas',text:r=>count(r.requests),sort:r=>r.requests},
      ...(database||browser?[]:[{label:'Falhas',text:(r:Measure)=>count(r.failed),sort:(r:Measure)=>r.failed},
        {label:'Recusadas (acesso ou dado inválido)',text:(r:Measure)=>count(r.rejected),detail:true}]),
      {label:'Metade em até',text:r=>time(r.p50),detail:true},{label:'Média',text:r=>time(r.average),detail:true},
      {label:'Mais lenta',text:r=>time(r.max),detail:true}]}/>
  </section>;
}

const high=210,left=58,right=14,top=14,bottom=30;
function TimeChart({points,hours}:{points:Point[];hours:number}){
  const box=useRef<HTMLDivElement>(null),[width,resize]=useState(720),[at,select]=useState<number|null>(null);
  useEffect(()=>{
    if(!box.current)return;
    const watch=new ResizeObserver(([entry])=>{if(entry)resize(Math.max(260,Math.round(entry.contentRect.width)));});
    watch.observe(box.current);
    return ()=>watch.disconnect();
  },[]);
  const end=Date.now(),start=end-hours*3_600_000,limit=ceiling(Math.max(0,...points.map(p=>p.p95)));
  const x=(p:{at:string})=>left+Math.max(0,Math.min(1,(Date.parse(p.at)-start)/(end-start)))*(width-left-right);
  const y=(ms:number)=>top+(1-ms/limit)*(high-top-bottom);
  const label=(ms:number)=>new Date(ms).toLocaleString('pt-BR',hours>24?{day:'2-digit',month:'2-digit'}:{hour:'2-digit',minute:'2-digit'});
  const point=at===null?undefined:points[at];
  function near(clientX:number){
    const position=clientX-box.current!.getBoundingClientRect().left;
    select(points.reduce((best,p,i)=>Math.abs(x(p)-position)<Math.abs(x(points[best]!)-position)?i:best,0));
  }
  function keys(event:KeyboardEvent){
    const move={ArrowLeft:-1,ArrowRight:1}[event.key];
    if(event.key==='Escape')select(null);
    if(!move)return;
    event.preventDefault();
    select(Math.max(0,Math.min(points.length-1,(at??points.length-1)+(at===null?0:move))));
  }
  const ticks=width<480?2:4;
  return <>
    <div ref={box} className={s.chart}>{!points.length?<p>Nenhuma chamada no período.</p>:<>
      <svg width={width} height={high} role="img" tabIndex={0} aria-label="Tempo de resposta da API no período. Use as setas para percorrer os pontos."
        onPointerMove={e=>near(e.clientX)} onPointerDown={e=>near(e.clientX)} onPointerLeave={()=>select(null)} onKeyDown={keys} onBlur={()=>select(null)}>
        {[0,.5,1].map(part=><g key={part}><line x1={left} x2={width-right} y1={y(limit*part)} y2={y(limit*part)} className={part?s.grid:s.base}/>
          <text x={left-8} y={y(limit*part)+4} textAnchor="end">{time(limit*part)}</text></g>)}
        {Array.from({length:ticks+1},(_,i)=><text key={i} x={left+(width-left-right)*i/ticks} y={high-8} textAnchor={i===0?'start':i===ticks?'end':'middle'}>{label(start+(end-start)*i/ticks)}</text>)}
        {point&&<line x1={x(point)} x2={x(point)} y1={top} y2={high-bottom} className={s.cross}/>}
        {segments(points,hours).map(line=>line.length>1
          ?<polyline key={line[0]!.at} className={s.line} points={line.map(p=>x(p)+','+y(p.p95)).join(' ')}/>
          :<circle key={line[0]!.at} className={s.dot} cx={x(line[0]!)} cy={y(line[0]!.p95)} r={4}/>)}
        {point&&<circle className={s.dot} cx={x(point)} cy={y(point.p95)} r={5}/>}
      </svg>
      {point&&<div className={s.tip} role="status" style={x(point)>width/2?{right:width-x(point)+12}:{left:x(point)+12}}>
        <strong>{time(point.p95)}</strong><span>{moment(point.at)}</span><span>{count(point.requests)} chamadas · {count(point.failed)} falhas</span></div>}
    </>}</div>
    {!!points.length&&<details className="form-card"><summary>Ver em tabela</summary><RecordTable name="medições" rows={[...points].reverse()} columns={[
      {label:'Período',text:p=>moment(p.at),sort:p=>p.at},{label:'95% em até',text:p=>time(p.p95),sort:p=>p.p95},
      {label:'Chamadas',text:p=>count(p.requests),sort:p=>p.requests},{label:'Falhas',text:p=>count(p.failed),sort:p=>p.failed}]}/></details>}
  </>;
}
