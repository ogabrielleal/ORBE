'use client';
import {useEffect,useState} from 'react';
import {RecordList} from '@/components/record-list';
import {deptNames,statusName} from '@/lib/production-labels';
import {displayValue} from '@/lib/display-labels';
import {Status} from '@/components/detail-dialog';

type Task=Record<string,any>;
const finished=new Set(['completed','cancelled']);
function due(t:Task,now:number){
  if(finished.has(t.status))return 'Encerradas';
  if(t.status==='waiting_partner')return 'Com o cliente';
  const time=Date.parse(t.dueAt);
  if(!Number.isFinite(time))return 'Sem prazo';
  if(time<now)return 'Atrasadas';
  return new Date(time).toDateString()===new Date(now).toDateString()?'Para hoje':'Próximas';
}
export function TaskQueue({tasks,selected,busy,open,refresh,more}:{
  tasks:Task[];selected?:string;busy:boolean;open:(id:string)=>void;refresh:()=>void;more?:()=>void
}){
  const [period,periodChange]=useState('');
  const [dept,department]=useState('');
  const [month,competence]=useState('');
  const [sort,sorting]=useState('due');
  const [now,time]=useState(()=>Date.now());
  useEffect(()=>{const timer=setInterval(()=>time(Date.now()),60000);return ()=>clearInterval(timer);},[]);
  const base=tasks.filter(t=>(!dept||t.departmentCode===dept)&&(!month||t.competence===month));
  const rank:Record<string,number>={critical:0,urgent:0,high:1,normal:2,medium:2,low:3};
  const deadline=(t:Task)=>Date.parse(t.dueAt)||Number.MAX_SAFE_INTEGER;
  const rows=base.filter(t=>!period||due(t,now)===period).sort((a,b)=>
    (sort==='priority'?(rank[a.priority]??4)-(rank[b.priority]??4):sort==='new'?Date.parse(b.createdAt)-Date.parse(a.createdAt):0)||deadline(a)-deadline(b));
  return <>
    <div className="task-lens" role="group" aria-label="Priorizar tarefas">
      {['','Atrasadas','Para hoje','Próximas','Com o cliente','Sem prazo','Encerradas'].map(p=>
        <button key={p} type="button" aria-pressed={period===p} onClick={()=>periodChange(p)}>
          {p||'Todas'} <b>{p?base.filter(t=>due(t,now)===p).length:base.length}</b>
        </button>)}
    </div>
    <div className="list-tools">
      <label className="list-facet">Departamento<select value={dept} onChange={e=>department(e.target.value)}>
        <option value="">Todos</option>{[...new Set(tasks.map(t=>t.departmentCode).filter(Boolean))].map(d=><option key={d} value={d}>{deptNames[d]??d}</option>)}
      </select></label>
      <label className="list-facet">Competência<select value={month} onChange={e=>competence(e.target.value)}>
        <option value="">Todas</option>{[...new Set(tasks.map(t=>t.competence).filter(Boolean))].sort().reverse().map(m=><option key={m}>{m}</option>)}
      </select></label>
      <label className="list-facet">Ordenar por<select value={sort} onChange={e=>sorting(e.target.value)}>
        <option value="due">Prazo</option><option value="priority">Prioridade</option><option value="new">Mais recentes</option>
      </select></label>
      <button type="button" disabled={busy} onClick={refresh}>Atualizar fila</button>
      {(dept||month||period||sort!=='due')&&<button type="button" onClick={()=>{department('');competence('');periodChange('');sorting('due');}}>Restaurar fila</button>}
    </div>
    {more&&<p>Filtros e totais consideram as {tasks.length} tarefas carregadas. <button type="button" disabled={busy} onClick={more}>Carregar mais tarefas</button></p>}
    {!tasks.length?<p>Nenhuma tarefa para este escritório.</p>:
      <RecordList name="tarefas" rows={rows}
        describe={t=>[t.workCode,t.title,t.establishmentName,t.cnpj,t.competence,deptNames[t.departmentCode],statusName[t.status],displayValue('priority',t.priority)].join(' ')}
        facet={t=>statusName[t.status]??t.status} facetLabel="Situação">{t=>
        <button type="button" aria-haspopup="dialog" className={'task-row '+(selected===t.id?'active':'')} disabled={busy} onClick={()=>open(t.id)}>
          <strong>{t.workCode} · {t.title}</strong>
          <span>{[t.establishmentName,t.competence].filter(Boolean).join(' · ')}</span>
          <span><Status text={statusName[t.status]??t.status}/>{['critical','urgent','high'].includes(t.priority)&&' Prioridade '+displayValue('priority',t.priority).toLowerCase()}</span>
          <small data-late={due(t,now)==='Atrasadas'}>{due(t,now)} · {displayValue('dueAt',t.dueAt)}</small>
        </button>}
      </RecordList>}
  </>;
}
export function TaskProgress({task}:{task:Task}){
  const items:Task[]=task.checklist??[],done=items.filter(i=>i.status==='completed').length;
  return <div className="task-progress">
    <strong>{statusName[task.status]??task.status} · {done} de {items.length} itens concluídos</strong>
    {items.length>0&&<progress max={items.length} value={done} aria-label="Conclusão da lista"/>}
    {!!task.dependencies?.length&&<span>Dependências cadastradas · {task.dependencies.length}</span>}
    {!!task.history?.length&&<details><summary>Histórico da tarefa</summary>
      <ol>{task.history.map((h:Task,index:number)=><li key={index}>{displayValue('changedAt',h.changedAt)} · {statusName[h.newStatus]??h.newStatus} {h.reason&&' · '+h.reason}</li>)}</ol>
    </details>}
  </div>;
}