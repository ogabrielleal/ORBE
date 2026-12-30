'use client';
import { Records, RecordTable } from '@/components/record-list';
import { displayLabel, displayValue } from '@/lib/display-labels';
import { Picker } from '@/components/picker';
import { userChoices } from '@/lib/admin-lists';
import { PageHeading, ModuleTabs, useView } from '@/components/workspace';
import { modules, type View } from '@/lib/navigation';
import { MonitoringPanel } from './monitoring';
import { LawsPanel } from './laws';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../../components/auth-provider';
import { apiRequest } from '../../lib/api';

type Row=Record<string,unknown>;
type Tab=View<'technology'>;
export default function TechnologyPage(){
 const auth=useAuth();const [tab,setTab]=useView('technology');const [rows,setRows]=useState<Row[]>([]);const [dash,setDash]=useState<Row|null>(null);
 const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const [reportRuns,setReportRuns]=useState<Row[]>([]);const [reportId,setReportId]=useState('');const [reportCode,setReportCode]=useState('orbe.platform.summary');const [reportName,setReportName]=useState('Resumo operacional da plataforma');const [selectedReport,setSelectedReport]=useState<Row|null>(null);
 const [title,setTitle]=useState('');const [description,setDescription]=useState('');const [priority,setPriority]=useState('normal');
 const [provider,setProvider]=useState('webhook.generic');const [displayName,setDisplayName]=useState('');const [secretReference,setSecretReference]=useState('');
 const [code,setCode]=useState('');const [body,setBody]=useState('');const [recipient,setRecipient]=useState('');const [startsAt,setStartsAt]=useState('');const [endsAt,setEndsAt]=useState('');
 const [reports,setReports]=useState<Row[]>([]);const [people,setPeople]=useState<Row[]>([]);
 const token=useCallback(()=>auth.getAccessToken(),[auth]);
 const req=useCallback(async<T,>(path:string,method='GET',body?:unknown)=>apiRequest<T>(path,await token(),{method,body}),[token]);
 const revision=useRef(0);
 const refresh=useCallback(async(t:Tab=tab)=>{const current=++revision.current,stale=()=>current!==revision.current;setError('');try{
  if(t==='overview'){const summary=await req<Row>('/platform/technology/dashboard');if(stale())return;setDash(summary);setRows([]);}
  const list=({itsm:'itsm/maintenance-windows',integrations:'integrations/connections',knowledge:'knowledge/articles'} as Partial<Record<Tab,string>>)[t];
  if(list){const found=await req<Row[]>('/platform/technology/'+list);if(stale())return;setRows(found);}
  if(t==='bi'){const [d,ds,rr,saved]=await Promise.all([req<Row>('/platform/technology/bi/dashboard'),req<Row[]>('/platform/technology/bi/dashboards'),req<Row[]>('/platform/technology/bi/report-runs'),req<Row[]>('/platform/technology/bi/reports')]);if(stale())return;setReports(saved);setDash(d);setRows(ds);setReportRuns(rr);}
  if(t==='notifications'){const [inbox,users]=await Promise.all([req<Row[]>('/platform/technology/notifications/inbox'),req<Row[]>('/admin/platform/users')]);if(stale())return;setRows(inbox);setPeople(users);}
 }catch(e){if(!stale())setError(e instanceof Error?e.message:'Falha ao carregar dados.');}},[req,tab]);
 useEffect(()=>{setRows([]);if(auth.authenticated)void refresh(tab);},[auth.authenticated,tab,refresh]);
 async function act(fn:()=>Promise<unknown>){setBusy(true);setError('');setMessage('');try{await fn();setMessage('Operação registrada.');setTitle('');setDescription('');setBody('');setCode('');await refresh(tab);}catch(e){setError(e instanceof Error?e.message:'Falha na operação.');}finally{setBusy(false);}}
 if(!auth.authenticated)return <main className="management-shell"><h1>{modules.technology.title}</h1><button onClick={()=>void auth.login()}>Entrar</button></main>;
 const cards=dash?Object.entries(dash).filter(([,v])=>v&&typeof v==='object').flatMap(([,v])=>Object.entries(v as Row).map(([a,b])=>({label:displayLabel(a),value:displayValue(a,b)}))):[];
 return <main className="management-shell">
  <PageHeading id="technology"/>
  <ModuleTabs id="technology" active={tab} select={setTab} disabled={busy}/>
  {error&&<div className="management-alert error">{error}</div>}{message&&<div className="management-alert success">{message}</div>}
  {tab==='overview'&&<section className="management-kpis">{cards.map(x=><div key={x.label}><small>{x.label}</small><strong>{x.value}</strong></div>)}</section>}
  {tab==='monitoring'&&<MonitoringPanel/>}
  {tab==='laws'&&<LawsPanel/>}
  {tab==='itsm'&&<section className="management-card"><h2>Manutenção</h2><p>Programe períodos de manutenção. Para abrir chamados e gerenciar ativos ou licenças, acesse <a href="/management?view=itsm">Suporte de TI</a>.</p><details className="form-card"><summary>Agendar manutenção</summary><div className="management-form"><label className="work-field"><span>Título da manutenção</span><input value={title} onChange={e=>setTitle(e.target.value)} /></label><label className="work-field"><span>Código do sistema (ex.: API)</span><input value={description} onChange={e=>setDescription(e.target.value)} /></label><label className="work-field"><span>Início</span><input type="datetime-local" value={startsAt} onChange={e=>setStartsAt(e.target.value)}/></label><label className="work-field"><span>Término</span><input type="datetime-local" value={endsAt} onChange={e=>setEndsAt(e.target.value)}/></label><div className="work-actions"><button disabled={busy} onClick={()=>void act(()=>req('/platform/technology/itsm/maintenance-windows','POST',{title,systemCode:description,startsAt:new Date(startsAt).toISOString(),endsAt:new Date(endsAt).toISOString()}))}>Agendar manutenção</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setTitle('');setDescription('');setStartsAt('');setEndsAt('')}}>Cancelar edição</button></div></div></details><Rows name="janelas de manutenção" rows={rows}/></section>}
  {tab==='integrations'&&<><details className="management-card form-card"><summary>Cadastrar conexão</summary><div className="management-form"><label className="work-field"><span>Provedor</span><select value={provider} onChange={e=>setProvider(e.target.value)}><option value="webhook.generic">Webhook</option><option value="accounting.generic">Contábil</option><option value="payroll.generic">Pessoal</option><option value="fiscal.generic">Fiscal</option><option value="bank.ofx">Extrato bancário (OFX)</option><option value="smtp.generic">E-mail (SMTP)</option></select></label><label className="work-field"><span>Nome da conexão</span><input value={displayName} onChange={e=>setDisplayName(e.target.value)} /></label><label className="work-field"><span>Referência do segredo no cofre (não cole o segredo)</span><input value={secretReference} onChange={e=>setSecretReference(e.target.value)} /></label><div className="work-actions"><button disabled={busy} onClick={()=>void act(()=>req('/platform/technology/integrations/connections','POST',{providerCode:provider,displayName,secretReference,mode:'shared',config:{}}))}>Cadastrar conexão</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setProvider('webhook.generic');setDisplayName('');setSecretReference('')}}>Cancelar edição</button></div></div></details><section className="management-card"><h2>Conexões registradas</h2><Rows name="conexões registradas" rows={rows} actions={row=><>
    {row.status!=='active'&&<button type="button" disabled={busy} onClick={()=>void act(()=>req(`/platform/technology/integrations/connections/${row.id}/status`,'POST',{status:'active'}))}>Ativar conexão homologada</button>}
    <button type="button" disabled={busy} onClick={()=>void act(()=>req(`/platform/technology/integrations/connections/${row.id}/runs`,'POST',{operationCode:'health.check',idempotencyKey:crypto.randomUUID(),direction:'outbound',payload:{requestedAt:new Date().toISOString()}}))}>Enfileirar teste de conexão</button></>}/></section></>}
  {tab==='bi'&&<>
   <section className="management-card"><h2>Indicadores</h2><Rows name="indicadores" rows={rows}/><p>Os indicadores usam consultas predefinidas.</p></section>
   <section className="management-card"><h2>Relatórios operacionais</h2><p>Solicite o relatório e acompanhe o andamento em Execuções recentes.</p>
    <details className="form-card"><summary>Cadastrar ou gerar relatório</summary><div className="management-form">
     <label className="work-field"><span>Modelo do relatório</span><select value={reportCode} onChange={e=>{setReportCode(e.target.value);setReportName(e.target.selectedOptions[0]?.text??'Relatório ORBE');}}>
      <option value="orbe.platform.summary">Resumo operacional da plataforma</option>
      <option value="orbe.partners.overview">Visão geral dos escritórios parceiros</option>
      <option value="orbe.queues.health">Saúde das filas e integrações</option>
     </select></label>
     <label className="work-field"><span>Nome do relatório</span><input value={reportName} onChange={e=>setReportName(e.target.value)} /></label>
     <div className="work-actions"><button disabled={busy||!reportName.trim()} onClick={()=>void act(async()=>{const created=await req<Row>('/platform/technology/bi/reports','POST',{code:reportCode,name:reportName,sourceDomain:'platform',parametersSchema:{}});setReportId(String(created.id));})}>Cadastrar relatório</button></div>
     <Picker label="Relatório cadastrado" value={reportId} change={setReportId} options={reports.map(r=>({value:String(r.id),text:String(r.name),hint:String(r.code)}))}
      hint={reports.length?undefined:'Cadastre um relatório acima para poder gerar.'}/>
     <div className="work-actions"><button disabled={busy||!reportId.trim()} onClick={()=>void act(()=>req(`/platform/technology/bi/reports/${reportId}/run`,'POST',{parameters:{}}))}>Gerar relatório</button>
    <button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setReportCode('orbe.platform.summary');setReportName('Resumo operacional da plataforma')}}>Cancelar edição</button></div></div></details>
    <h3>Execuções recentes</h3>
    {!reportRuns.length?<p>Nenhuma execução solicitada.</p>:<RecordTable name="relatórios" rows={reportRuns} columns={[
    {label:'Relatório',text:run=>String(run.name??run.reportCode)},
    {label:'Situação',text:run=>String(run.status)},
    {label:'Linhas',text:run=>String(run.rowCount??'—')},
    {label:'Gerado em',text:run=>String(run.generatedAt??'—')},
  ]} actions={run=><button disabled={busy} onClick={()=>void act(async()=>setSelectedReport(await req<Row>(`/platform/technology/bi/report-runs/${run.id}`)))}>Consultar</button>}/>}
    {selectedReport&&<div className="management-alert success"><strong>{String(selectedReport.reportCode)} · {String(selectedReport.status)}</strong><p>Gerado em: {String(selectedReport.generatedAt??'aguardando processamento')}</p><p>Registros: {String(selectedReport.rowCount??'—')}</p><p>Integridade SHA-256: {String(selectedReport.outputSha256??'ainda não disponível')}</p>{Boolean(selectedReport.errorSummary)&&<p>Falha: {String(selectedReport.errorSummary)}</p>}<Rows name="resultados do relatório" rows={reportResultRows(selectedReport.outputPayload)}/></div>}
   </section>
  </>}
  {tab==='knowledge'&&<><details className="management-card form-card"><summary>Criar manual ou procedimento</summary><div className="management-form"><label className="work-field"><span>Código (ex.: POP-FIS-001)</span><input value={code} onChange={e=>setCode(e.target.value)} /></label><label className="work-field"><span>Título</span><input value={title} onChange={e=>setTitle(e.target.value)} /></label><label className="work-field"><span>Conteúdo Markdown</span><textarea value={body} onChange={e=>setBody(e.target.value)} /></label><div className="work-actions"><button disabled={busy} onClick={()=>void act(()=>req('/platform/technology/knowledge/articles','POST',{code,title,bodyMarkdown:body,audience:'internal'}))}>Criar artigo</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setCode('');setTitle('');setBody('')}}>Cancelar edição</button></div></div></details><section className="management-card"><h2>Biblioteca</h2><Rows name="biblioteca" rows={rows}/></section></>}
  {tab==='notifications'&&<><details className="management-card form-card"><summary>Enviar notificação interna</summary><div className="management-form"><Picker label="Destinatário" value={recipient} change={setRecipient} options={userChoices(people)} free placeholder="Buscar pelo nome ou e-mail" hint="Fora da lista? Informe o identificador."/><label className="work-field"><span>Tipo de evento</span><input value={title} onChange={e=>setTitle(e.target.value)} /></label><label className="work-field"><span>Mensagem</span><textarea value={body} onChange={e=>setBody(e.target.value)} /></label><div className="work-actions"><button disabled={busy||!recipient||!title.trim()||!body.trim()} onClick={()=>void act(()=>req('/platform/technology/notifications/enqueue','POST',{recipientUserId:recipient,eventType:title,idempotencyKey:crypto.randomUUID(),channel:'in_app',payload:{message:body}}))}>Enfileirar notificação</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setRecipient('');setTitle('');setBody('')}}>Cancelar edição</button></div></div></details><section className="management-card"><h2>Caixa de entrada</h2><Rows name="caixa de entrada" rows={rows}/></section></>}
 </main>;
}
function Rows({name,rows=[],empty,actions}:{name:string;rows:Row[];empty?:string;actions?:(row:Row)=>ReactNode}){
  return <Records name={name} rows={rows} empty={empty} actions={actions}/>;
}

function reportResultRows(value:unknown):Row[]{
 if(!value||typeof value!=='object'||Array.isArray(value))return [];
 const root=value as Row;const data=root.data;
 if(!data||typeof data!=='object')return [];
 if(Array.isArray((data as Row).groups))return (data as Row).groups as Row[];
 return Object.entries(data as Row).map(([metric,result])=>({metric,result:typeof result==='object'?JSON.stringify(result):String(result??'—')}));
}
