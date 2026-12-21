'use client';
import { withInitialView } from '../../lib/initial-selection';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../components/auth-provider';
import { apiRequest } from '../../lib/api';

type Row=Record<string,unknown>;
type Tab='overview'|'itsm'|'integrations'|'bi'|'knowledge'|'notifications';
const tabs:{id:Tab;label:string}[]=[
 {id:'overview',label:'Visão geral'},{id:'itsm',label:'Tecnologia / ITSM'},
 {id:'integrations',label:'Integrações'},{id:'bi',label:'BI e relatórios'},
 {id:'knowledge',label:'Conhecimento'},{id:'notifications',label:'Notificações'}
];
export default withInitialView<Tab>(tabs.map(t => t.id), 'overview', TechnologyPage);
function TechnologyPage({initialView}:{initialView:Tab}){
 const auth=useAuth();const [tab,setTab]=useState<Tab>(initialView);const [rows,setRows]=useState<Row[]>([]);const [dash,setDash]=useState<Row|null>(null);
 const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const [reportRuns,setReportRuns]=useState<Row[]>([]);const [reportId,setReportId]=useState('');const [reportCode,setReportCode]=useState('orbe.platform.summary');const [reportName,setReportName]=useState('Resumo operacional da plataforma');const [selectedReport,setSelectedReport]=useState<Row|null>(null);
 const [title,setTitle]=useState('');const [description,setDescription]=useState('');const [priority,setPriority]=useState('normal');
 const [provider,setProvider]=useState('webhook.generic');const [displayName,setDisplayName]=useState('');const [secretReference,setSecretReference]=useState('');const [connectionId,setConnectionId]=useState('');
 const [code,setCode]=useState('');const [body,setBody]=useState('');const [recipient,setRecipient]=useState('');const [startsAt,setStartsAt]=useState('');const [endsAt,setEndsAt]=useState('');
 const token=useCallback(()=>auth.getAccessToken(),[auth]);
 const req=useCallback(async<T,>(path:string,method='GET',body?:unknown)=>apiRequest<T>(path,await token(),{method,body}),[token]);
 const refresh=useCallback(async(t:Tab=tab)=>{setError('');try{
  if(t==='overview'){setDash(await req<Row>('/platform/technology/dashboard'));setRows([]);}
  if(t==='itsm')setRows(await req<Row[]>('/platform/technology/itsm/maintenance-windows'));
  if(t==='integrations')setRows(await req<Row[]>('/platform/technology/integrations/connections'));
  if(t==='bi'){const [d,ds,rr]=await Promise.all([req<Row>('/platform/technology/bi/dashboard'),req<Row[]>('/platform/technology/bi/dashboards'),req<Row[]>('/platform/technology/bi/report-runs')]);setDash(d);setRows(ds);setReportRuns(rr);}
  if(t==='knowledge')setRows(await req<Row[]>('/platform/technology/knowledge/articles'));
  if(t==='notifications')setRows(await req<Row[]>('/platform/technology/notifications/inbox'));
 }catch(e){setError(e instanceof Error?e.message:'Falha ao carregar dados.');}},[req,tab]);
 useEffect(()=>{if(auth.authenticated)void refresh(tab);},[auth.authenticated,tab,refresh]);
 async function act(fn:()=>Promise<unknown>){setBusy(true);setError('');setMessage('');try{await fn();setMessage('Operação registrada.');setTitle('');setDescription('');setBody('');setCode('');await refresh(tab);}catch(e){setError(e instanceof Error?e.message:'Falha na operação.');}finally{setBusy(false);}}
 if(!auth.authenticated)return <main className="management-shell"><h1>ORBE Tecnologia e Inteligência</h1><button onClick={()=>void auth.login()}>Entrar</button></main>;
 const cards=dash?Object.entries(dash).filter(([,v])=>v&&typeof v==='object').flatMap(([k,v])=>Object.entries(v as Row).map(([a,b])=>({label:`${k} · ${a}`,value:String(b)}))):[];
 return <main className="management-shell">
  <header className="management-header"><div><div className="management-eyebrow">ORBE ERP · F. TECNOLOGIA, INTEGRAÇÕES E INTELIGÊNCIA</div><h1>Tecnologia e Inteligência</h1><p>ITSM, integrações, indicadores, conhecimento e comunicação operacional.</p></div><button onClick={()=>void auth.logout()}>Sair</button></header>
  <nav className="management-tabs" aria-label="Tecnologia">{tabs.map(x=><button key={x.id} aria-pressed={tab===x.id} className={tab===x.id?'selected':''} onClick={()=>setTab(x.id)}>{x.label}</button>)}</nav>
  {error&&<div className="management-alert error">{error}</div>}{message&&<div className="management-alert success">{message}</div>}
  {tab==='overview'&&<section className="management-kpis">{cards.map(x=><div key={x.label}><small>{x.label}</small><strong>{x.value}</strong></div>)}</section>}
  {tab==='itsm'&&<section className="management-card"><h2>Extensões de ITSM</h2><p>Chamados, ativos, licenças, mudanças e backups continuam no módulo D já existente. Esta área F administra políticas SLA e janelas de manutenção compartilhadas pelo ITSM.</p><p><a href="/management">Abrir gestão ITSM existente</a></p><h3>Janelas de manutenção</h3><div className="management-form"><label className="work-field"><span>Título da manutenção</span><input value={title} onChange={e=>setTitle(e.target.value)} /></label><label className="work-field"><span>Código do sistema (ex.: API)</span><input value={description} onChange={e=>setDescription(e.target.value)} /></label><label className="work-field"><span>Início</span><input type="datetime-local" value={startsAt} onChange={e=>setStartsAt(e.target.value)}/></label><label className="work-field"><span>Término</span><input type="datetime-local" value={endsAt} onChange={e=>setEndsAt(e.target.value)}/></label><button disabled={busy} onClick={()=>void act(()=>req('/platform/technology/itsm/maintenance-windows','POST',{title,systemCode:description,startsAt:new Date(startsAt).toISOString(),endsAt:new Date(endsAt).toISOString()}))}>Agendar manutenção</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setTitle('');setDescription('');setStartsAt('');setEndsAt('')}}>Cancelar edição</button></div><Rows rows={rows}/></section>}
  {tab==='integrations'&&<><section className="management-card"><h2>Cadastrar conexão</h2><div className="management-form"><label className="work-field"><span>Provedor</span><select value={provider} onChange={e=>setProvider(e.target.value)}><option>webhook.generic</option><option>accounting.generic</option><option>payroll.generic</option><option>fiscal.generic</option><option>bank.ofx</option><option>smtp.generic</option></select></label><label className="work-field"><span>Nome da conexão</span><input value={displayName} onChange={e=>setDisplayName(e.target.value)} /></label><label className="work-field"><span>Referência do segredo no cofre (não cole o segredo)</span><input value={secretReference} onChange={e=>setSecretReference(e.target.value)} /></label><button disabled={busy} onClick={()=>void act(()=>req('/platform/technology/integrations/connections','POST',{providerCode:provider,displayName,secretReference,mode:'shared',config:{}}))}>Cadastrar conexão</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setProvider('webhook.generic');setDisplayName('');setSecretReference('')}}>Cancelar edição</button></div></section><section className="management-card"><h2>Conexões registradas</h2><Rows rows={rows}/><div className="management-form"><label className="work-field"><span>ID da conexão</span><input value={connectionId} onChange={e=>setConnectionId(e.target.value)} /></label><button disabled={busy} onClick={()=>void act(()=>req(`/platform/technology/integrations/connections/${connectionId}/status`,'POST',{status:'active'}))}>Ativar conexão homologada</button><button disabled={busy} onClick={()=>void act(()=>req(`/platform/technology/integrations/connections/${connectionId}/runs`,'POST',{operationCode:'health.check',idempotencyKey:crypto.randomUUID(),direction:'outbound',payload:{requestedAt:new Date().toISOString()}}))}>Enfileirar teste de conexão</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setConnectionId('')}}>Cancelar edição</button></div></section></>}
  {tab==='bi'&&<>
   <section className="management-card"><h2>Indicadores governados</h2><Rows rows={rows}/><p>Indicadores executados por consultas predefinidas. Não é permitido executar SQL arbitrário enviado pelo usuário.</p></section>
   <section className="management-card"><h2>Relatórios operacionais</h2><p>Geração assíncrona por worker. Os relatórios disponíveis utilizam consultas revisadas, sem SQL fornecido pelo usuário.</p>
    <div className="management-form">
     <label className="work-field"><span>Modelo do relatório</span><select value={reportCode} onChange={e=>{setReportCode(e.target.value);setReportName(e.target.selectedOptions[0]?.text??'Relatório ORBE');}}>
      <option value="orbe.platform.summary">Resumo operacional da plataforma</option>
      <option value="orbe.partners.overview">Visão geral dos escritórios parceiros</option>
      <option value="orbe.queues.health">Saúde das filas e integrações</option>
     </select></label>
     <label className="work-field"><span>Nome do relatório</span><input value={reportName} onChange={e=>setReportName(e.target.value)} /></label>
     <button disabled={busy||!reportName.trim()} onClick={()=>void act(async()=>{const created=await req<Row>('/platform/technology/bi/reports','POST',{code:reportCode,name:reportName,sourceDomain:'platform',parametersSchema:{}});setReportId(String(created.id));})}>Cadastrar relatório</button>
     <label className="work-field"><span>ID do relatório cadastrado</span><input value={reportId} onChange={e=>setReportId(e.target.value)} /></label>
     <button disabled={busy||!reportId.trim()} onClick={()=>void act(()=>req(`/platform/technology/bi/reports/${reportId}/run`,'POST',{parameters:{}}))}>Gerar relatório</button>
    <button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setReportCode('orbe.platform.summary');setReportName('Resumo operacional da plataforma')}}>Cancelar edição</button></div>
    <h3>Execuções recentes</h3>
    {!reportRuns.length?<p>Nenhuma execução solicitada.</p>:<div className="management-table-wrap"><table className="management-table"><thead><tr><th>Relatório</th><th>Status</th><th>Linhas</th><th>Gerado em</th><th>Detalhes</th></tr></thead><tbody>{reportRuns.map(run=><tr key={String(run.id)}><td>{String(run.name??run.reportCode)}</td><td>{String(run.status)}</td><td>{String(run.rowCount??'—')}</td><td>{String(run.generatedAt??'—')}</td><td><button disabled={busy} onClick={()=>void act(async()=>setSelectedReport(await req<Row>(`/platform/technology/bi/report-runs/${run.id}`)))}>Consultar</button></td></tr>)}</tbody></table></div>}
    {selectedReport&&<div className="management-alert success"><strong>{String(selectedReport.reportCode)} · {String(selectedReport.status)}</strong><p>Gerado em: {String(selectedReport.generatedAt??'aguardando processamento')}</p><p>Registros: {String(selectedReport.rowCount??'—')}</p><p>Integridade SHA-256: {String(selectedReport.outputSha256??'ainda não disponível')}</p>{Boolean(selectedReport.errorSummary)&&<p>Falha: {String(selectedReport.errorSummary)}</p>}<Rows rows={reportResultRows(selectedReport.outputPayload)}/></div>}
   </section>
  </>}
  {tab==='knowledge'&&<><section className="management-card"><h2>Criar artigo ou POP</h2><div className="management-form"><label className="work-field"><span>Código (ex.: POP-FIS-001)</span><input value={code} onChange={e=>setCode(e.target.value)} /></label><label className="work-field"><span>Título</span><input value={title} onChange={e=>setTitle(e.target.value)} /></label><label className="work-field"><span>Conteúdo Markdown</span><textarea value={body} onChange={e=>setBody(e.target.value)} /></label><button disabled={busy} onClick={()=>void act(()=>req('/platform/technology/knowledge/articles','POST',{code,title,bodyMarkdown:body,audience:'internal'}))}>Criar artigo</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setCode('');setTitle('');setBody('')}}>Cancelar edição</button></div></section><section className="management-card"><h2>Biblioteca</h2><Rows rows={rows}/></section></>}
  {tab==='notifications'&&<><section className="management-card"><h2>Enviar notificação interna</h2><div className="management-form"><label className="work-field"><span>ID do usuário destinatário</span><input value={recipient} onChange={e=>setRecipient(e.target.value)} /></label><label className="work-field"><span>Tipo de evento</span><input value={title} onChange={e=>setTitle(e.target.value)} /></label><label className="work-field"><span>Mensagem</span><textarea value={body} onChange={e=>setBody(e.target.value)} /></label><button disabled={busy} onClick={()=>void act(()=>req('/platform/technology/notifications/enqueue','POST',{recipientUserId:recipient,eventType:title,idempotencyKey:crypto.randomUUID(),channel:'in_app',payload:{message:body}}))}>Enfileirar notificação</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setRecipient('');setTitle('');setBody('')}}>Cancelar edição</button></div></section><section className="management-card"><h2>Caixa de entrada</h2><Rows rows={rows}/></section></>}
 </main>;
}
function Rows({rows}:{rows:Row[]}){if(!rows.length)return <p>Nenhum registro encontrado.</p>;return <div className="management-table-wrap"><table className="management-table"><thead><tr>{Object.keys(rows[0] ?? {}).slice(0,7).map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={String(r.id??i)}>{Object.keys(rows[0] ?? {}).slice(0,7).map(k=><td key={k}>{typeof r[k]==='object'?JSON.stringify(r[k]):String(r[k]??'—')}</td>)}</tr>)}</tbody></table></div>}

function reportResultRows(value:unknown):Row[]{
 if(!value||typeof value!=='object'||Array.isArray(value))return [];
 const root=value as Row;const data=root.data;
 if(!data||typeof data!=='object')return [];
 if(Array.isArray((data as Row).groups))return (data as Row).groups as Row[];
 return Object.entries(data as Row).map(([metric,result])=>({metric,result:typeof result==='object'?JSON.stringify(result):String(result??'—')}));
}
