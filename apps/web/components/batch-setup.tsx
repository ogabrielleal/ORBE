'use client';

import { useState } from 'react';
import { useAuth } from './auth-provider';
import { apiRequest } from '../lib/api';
import { areaNames, bestModel, groups, pending, plan, sameRegime, situation, type Company, type Context, type GroupId } from '../lib/batch-setup';
import { regimeNames, type Choice } from '../lib/choices';
import { DetailDialog } from './detail-dialog';
import { RecordTable } from './record-list';
import s from './batch-setup.module.css';

export type Saved=Pick<Company,'id'|'revision'|'preferences'>;
type Props={tenant:string;companies:Company[];context:Context;openId?:string;busy:boolean;text:(key:string,value:string)=>string;
  saved:(rows:Saved[])=>void;open?:(id:string)=>void};
const limit=200;
const regime=(c:Company)=>c.regime?regimeNames[c.regime]??c.regime:'Não informado';

/** What is missing in each company and the entry point to configure several at once. */
export function CompaniesStatus({tenant,companies,context,openId,busy,text,saved,open}:Props){
  const [model,setModel]=useState<string|null>(null),[message,setMessage]=useState('');
  const state=new Map(companies.map(c=>[c.id,pending(c,context)]));
  const waiting=companies.filter(c=>situation(state.get(c.id)!)!=='Configuração completa').length;
  const first=bestModel(companies,context,openId);
  return <details className="engine-card">
    <summary style={{cursor:'pointer',fontWeight:700}}>Situação das empresas · {waiting?waiting+' com pendência':'todas configuradas'}</summary>
    <p>Mostra o que falta na configuração de cada empresa ativa. Não indica apuração aprovada nem competência fechada: confira isso no painel de cada departamento. Um modelo copia os padrões de uma empresa já configurada para outras do mesmo regime.</p>
    <div className="engine-actions"><button type="button" disabled={busy||!first} aria-haspopup="dialog" onClick={()=>{setMessage('');setModel(first!.id);}}>Aplicar modelo a várias empresas</button></div>
    {!first&&<p>Configure uma empresa com regime informado no cadastro para usá-la como modelo.</p>}
    {message&&<p role="status">{message}</p>}
    <RecordTable name="situação das empresas" rows={companies} titleOf={c=>c.name} extraSearch={c=>c.cnpj}
      columns={[{label:'Empresa',text:c=>c.name},{label:'Regime',text:regime},{label:'Situação',text:c=>situation(state.get(c.id)!),sort:c=>state.get(c.id)!.missing.length}]}
      details={c=>{
        const {missing,alerts}=state.get(c.id)!;
        return <>
          <p>CNPJ {c.cnpj} · {regime(c)}</p>
          {alerts.length>0&&<><h3>A conferir</h3><ul>{alerts.map(a=><li key={a}>{a}</li>)}</ul></>}
          {context.areas.map(area=>{
            const list=missing.filter(m=>m.area===area);
            return list.length>0&&<section key={area}><h3>Falta em {areaNames[area]}</h3><ul>{list.map(m=><li key={m.label}>{m.label}</li>)}</ul></section>;
          })}
          {!missing.length&&!alerts.length&&<p>Nada pendente.</p>}
        </>;
      }}
      actions={c=><>
        {open&&<button type="button" disabled={busy} onClick={()=>open(c.id)}>Abrir configuração</button>}
        {c.regime&&Object.keys(c.preferences).length>0&&<button type="button" disabled={busy} onClick={()=>{setMessage('');setModel(c.id);}}>Usar como modelo</button>}
      </>}/>
    {model&&<BatchSetup tenant={tenant} companies={companies} context={context} start={model} text={text} close={()=>setModel(null)}
      saved={rows=>{saved(rows);setMessage('Modelo aplicado a '+rows.length+(rows.length===1?' empresa.':' empresas.'));}}/>}
  </details>;
}

function BatchSetup({tenant,companies,context,start,text,close,saved}:{tenant:string;companies:Company[];context:Context;start:string;
  text:Props['text'];close:()=>void;saved:Props['saved']}){
  const {getAccessToken}=useAuth();
  const [modelId,setModelId]=useState(start),[replace,setReplace]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [chosen,setChosen]=useState<GroupId[]>(()=>groups.filter(g=>g.on).map(g=>g.id));
  // null: every company with something to fill.
  const [picked,setPicked]=useState<string[]|null>(null);
  const model=companies.find(c=>c.id===modelId)!;
  const plans=sameRegime(model,companies).map(c=>plan(model,c,chosen,replace,context));
  const ready=plans.filter(p=>p.changes.length),still=plans.filter(p=>!p.changes.length);
  const selected=ready.filter(p=>!picked||picked.includes(p.company.id));
  const all=selected.flatMap(p=>p.changes),over=all.filter(c=>c.from).length,others=companies.length-1-plans.length;
  const toggle=(id:string,on:boolean)=>setPicked([...selected.map(p=>p.company.id).filter(x=>x!==id),...(on?[id]:[])]);
  async function apply(){
    setBusy(true);setError('');
    try{
      const rows=await apiRequest<Saved[]>('/tenants/current/calculation-defaults/batch',await getAccessToken(),{tenantId:tenant,method:'PUT',
        body:{modelId,items:selected.map(p=>({establishmentId:p.company.id,revision:p.company.revision,preferences:p.preferences}))}});
      saved(rows);close();
    }catch(e){
      // Without an answer it is not known whether the server finished.
      setError(e instanceof TypeError?'Sem resposta do servidor. Recarregue a tela para conferir se o modelo foi aplicado.'
        :(e instanceof Error?e.message:'Não foi possível salvar.')+' Nenhuma empresa foi alterada.');
      setBusy(false);
    }
  }
  return <DetailDialog title="Aplicar modelo a várias empresas" subtitle={regime(model)} close={close} keepOpen
    actions={<button type="button" disabled={busy||!selected.length||selected.length>limit} onClick={()=>void apply()}>
      {busy?'Salvando…':'Confirmar e salvar'+(selected.length?' ('+selected.length+')':'')}</button>}>
    {error&&<p role="alert" className={s.error}>{error}</p>}
    <fieldset className={s.plain} disabled={busy}>
      <label className={s.model}>Empresa modelo<select value={modelId} onChange={e=>{setModelId(e.target.value);setPicked(replace?[]:null);}}>
        {companies.filter(c=>c.regime&&Object.keys(c.preferences).length).map(c=><option key={c.id} value={c.id}>{c.name} · {regime(c)}</option>)}</select>
        <small>São usados os valores já salvos. Sócio e pró-labore nunca são copiados.</small></label>
      <h3>O que aplicar</h3>
      {groups.filter(g=>context.areas.includes(g.area)).map(g=><label key={g.id} className={s.check}>
        <input type="checkbox" checked={chosen.includes(g.id)} onChange={e=>setChosen(old=>e.target.checked?[...old,g.id]:old.filter(x=>x!==g.id))}/>
        <span>{g.label}{g.hint&&<small>{g.hint}</small>}</span></label>)}
      <label className={s.check}><input type="checkbox" checked={replace} onChange={e=>{setReplace(e.target.checked);setPicked(e.target.checked?[]:null);}}/>
        <span>Substituir valores diferentes do modelo<small>Desmarcado, só os campos vazios são preenchidos.</small></span></label>
      <h3>Empresas do mesmo regime</h3>
      {ready.length>1&&<label className={s.check}><input type="checkbox" checked={selected.length===ready.length} onChange={e=>setPicked(e.target.checked?ready.map(p=>p.company.id):[])}/>
        <span>Selecionar todas</span></label>}
      {ready.map(p=><div key={p.company.id} className={s.company}>
        <input type="checkbox" aria-label={'Aplicar em '+p.company.name} checked={selected.includes(p)} onChange={e=>toggle(p.company.id,e.target.checked)}/>
        <details><summary><strong>{p.company.name}</strong><small>{counts(p.changes)}{p.kept.length>0&&' · '+p.kept.length+(p.kept.length===1?' diferente mantido':' diferentes mantidos')}</small></summary>
          <ul>{p.changes.map(c=><li key={c.key}><span>{c.label}</span>
            <b>{c.from&&<><s>{text(c.key,c.from)}</s> → </>}{c.to?text(c.key,c.to):'em branco'}</b>{c.source==='cadastro'&&<small>do cadastro</small>}</li>)}</ul>
          {p.kept.length>0&&<p>Mantidos como estão: {p.kept.join(', ')}.</p>}
          {p.notes.map(note=><p key={note}>{note}</p>)}
        </details></div>)}
      {!ready.length&&<p>{plans.length?'Nenhuma empresa do mesmo regime tem algo a receber deste modelo.':'Nenhuma outra empresa ativa tem este regime no cadastro.'}</p>}
      {still.length>0&&<details><summary>{still.length} sem alteração</summary><ul>{still.map(p=><li key={p.company.id}>{p.company.name}{p.kept.length>0&&' · diferente em: '+p.kept.join(', ')}{p.notes.length>0&&' · '+p.notes.join(' ')}</li>)}</ul></details>}
      {others>0&&<p>{others===1?'1 empresa de outro regime ou sem regime no cadastro não aparece.':others+' empresas de outro regime ou sem regime no cadastro não aparecem.'}</p>}
      {selected.length>limit&&<p role="alert">Selecione até {limit} empresas por vez.</p>}
      <p role="status" className={s.total}>{selected.length?all.length-over+' a preencher e '+over+' a substituir, em '+selected.length+(selected.length===1?' empresa':' empresas')+'.':'Nenhuma empresa selecionada.'}</p>
    </fieldset>
  </DetailDialog>;
}
function counts(changes:{from:string}[]){
  const over=changes.filter(c=>c.from).length,fill=changes.length-over;
  return [fill&&fill+' a preencher',over&&over+' a substituir'].filter(Boolean).join(' · ');
}
