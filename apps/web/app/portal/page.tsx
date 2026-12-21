'use client';
import { uploadDocument } from '../../lib/documents';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../components/auth-provider';
import { apiRequest } from '../../lib/api';
import { DocumentDownload } from '../../components/document-download';
import { ProductionWorkspace } from '../../components/production-workspace';

type Row=Record<string,any>;

export default function PartnerPortalPage() {
 const auth=useAuth();
 if(!auth.authenticated)return <main className="production-shell"><h1>Portal ORBE</h1><p>Entre para acessar o portal do escritório parceiro.</p><button onClick={()=>void auth.login()}>Entrar</button></main>;
 return <main className="production-shell"><header className="production-header"><div><div className="eyebrow">ORBE ERP · PORTAL DO PARCEIRO</div><h1>Central de solicitações</h1><p>Envie demandas, acompanhe protocolos e consulte entregas da sua carteira.</p></div><button onClick={()=>void auth.logout()}>Sair</button></header>
 <ProductionWorkspace>{tenant => <OfficeContent tenant={tenant}/>}</ProductionWorkspace>
 <footer>ORBE ERP · Portal do parceiro · Os prazos operacionais seguem contrato e calendário aplicável.</footer></main>;
}

function OfficeContent({tenant}:{tenant:string}) {
 const auth=useAuth();  const [accounts,setAccounts]=useState<Row[]>([]); const [establishments,setEstablishments]=useState<Row[]>([]); const [items,setItems]=useState<Row[]>([]); const [notifications,setNotifications]=useState<Row[]>([]); const [deliveries,setDeliveries]=useState<Row[]>([]); const [message,setMessage]=useState(''); const [error,setError]=useState(''); const [busy,setBusy]=useState(false); const [files,setFiles]=useState<File[]>([]); const [uploadRevision,setUploadRevision]=useState(0);
 const [form,setForm]=useState({establishmentId:'',departmentCode:'FISCAL',serviceCode:'FIS-ROTINA-MENSAL',competence:new Date().toISOString().slice(0,7),subject:'',description:'',priority:'normal'});
 const refresh=useCallback(async(t:string)=>{if(!t)return;const token=await auth.getAccessToken();const [a,e,i,n,d]=await Promise.all([
  apiRequest<Row[]>('/tenants/current/client-accounts',token,{tenantId:t}),apiRequest<Row[]>('/tenants/current/establishments',token,{tenantId:t}),apiRequest<Row[]>('/tenants/current/portal/intake',token,{tenantId:t}),apiRequest<Row[]>('/tenants/current/portal/notifications',token,{tenantId:t}),apiRequest<Row[]>('/tenants/current/workflow/deliveries',token,{tenantId:t})]);
  setAccounts(a);setEstablishments(e);setItems(i);setNotifications(n);setDeliveries(d);
 },[auth]);

 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');setMessage('');try{const token=await auth.getAccessToken();
 const documentIds: string[] = [];
 for (const file of files) {
   const uploaded = await uploadDocument(file, token, tenant, form.departmentCode);
   documentIds.push(uploaded.id);
 }
 await apiRequest('/tenants/current/portal/intake', token, {
   tenantId: tenant, method: 'POST', idempotencyKey: crypto.randomUUID(), body: { ...form, documentIds }
 });
 setFiles([]); setUploadRevision(n=>n+1);
 setMessage('Solicitação registrada e encaminhada para triagem.');setForm(x=>({...x,subject:'',description:''}));await refresh(tenant);}catch(e){setError(e instanceof Error?e.message:'Não foi possível registrar.');}finally{setBusy(false);}}
 async function acknowledge(id:string){setBusy(true);setError('');try{const token=await auth.getAccessToken();await apiRequest(`/tenants/current/workflow/deliveries/${id}/acknowledge`,token,{tenantId:tenant,method:'POST'});setMessage('Recebimento confirmado.');await refresh(tenant);}catch(e){setError(e instanceof Error?e.message:'Não foi possível confirmar.');}finally{setBusy(false);}}
 useEffect(() => {
   void refresh(tenant).catch(e => setError(e instanceof Error ? e.message : 'Falha ao carregar dados.'));
 }, [refresh, tenant]);

 return <>
 <p className="muted">{establishments.length} estabelecimento(s) · {accounts.length} conta(s)</p>
 {error&&<div className="production-error">{error}</div>}{message&&<div className="production-success">{message}</div>}
 <div className="production-grid"><section className="production-card"><h2>Nova solicitação</h2><form onSubmit={submit} className="production-form">
 <label>Estabelecimento<select required value={form.establishmentId} onChange={e=>setForm({...form,establishmentId:e.target.value})}><option value="">Selecione o CNPJ</option>{establishments.map(x=><option key={x.id} value={x.id}>{x.cnpj} · {x.legalName}</option>)}</select></label>
 <label>Departamento<select value={form.departmentCode} onChange={e=>setForm({...form,departmentCode:e.target.value,serviceCode:e.target.value==='FISCAL'?'FIS-ROTINA-MENSAL':e.target.value==='ACCOUNTING'?'CON-ROTINA-MENSAL':e.target.value==='PAYROLL'?'DP-FOLHA':'GERAL'})}><option value="FISCAL">Fiscal</option><option value="ACCOUNTING">Contábil</option><option value="PAYROLL">Departamento Pessoal</option><option value="GENERAL">Geral</option></select></label>
 <label>Serviço<input required value={form.serviceCode} onChange={e=>setForm({...form,serviceCode:e.target.value})}/></label><label>Competência<input type="month" value={form.competence} onChange={e=>setForm({...form,competence:e.target.value})}/></label>
 <label>Assunto<input required minLength={3} maxLength={180} value={form.subject} onChange={e=>setForm({...form,subject:e.target.value})}/></label><label>Prioridade<select value={form.priority} onChange={e=>setForm({...form,priority:e.target.value})}><option value="normal">Normal</option><option value="high">Alta</option><option value="critical">Crítica</option></select></label>
 <label className="wide">Descrição<textarea rows={4} maxLength={4000} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label><label className="wide">Documentos de suporte<input type="file" key={uploadRevision} disabled={busy} multiple onChange={e=>setFiles(Array.from(e.target.files??[]))}/><small>Até 10 MB por arquivo; PDFs, XML, planilhas, CSV, ZIP, imagens e TXT.</small></label><button disabled={busy||!tenant}>{busy?'Enviando...':'Registrar solicitação'}</button>
 <button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setForm({establishmentId:'',departmentCode:'FISCAL',serviceCode:'FIS-ROTINA-MENSAL',competence:new Date().toISOString().slice(0,7),subject:'',description:'',priority:'normal'});setFiles([]);setUploadRevision(n=>n+1);setError('');setMessage('Rascunho descartado.');}}>Cancelar edição</button></form><p className="production-note">O envio cria um protocolo e uma tarefa de triagem. A execução depende de contrato ativo cobrindo o CNPJ e o serviço.</p></section>
 <section className="production-card"><h2>Notificações</h2>{notifications.length?notifications.map(n=><article className="production-row" key={n.id}><strong>{n.title}</strong><p>{n.body}</p><small>{new Date(n.createdAt).toLocaleString('pt-BR')}</small></article>):<p className="muted">Nenhuma notificação.</p>}</section></div>
 <section className="production-card"><h2>Solicitações e protocolos</h2><div className="production-table"><table><thead><tr><th>Protocolo</th><th>CNPJ</th><th>Departamento</th><th>Assunto</th><th>Status</th><th>Data</th></tr></thead><tbody>{items.map(x=><tr key={x.id}><td>{x.requestCode}</td><td>{x.cnpj}</td><td>{x.departmentCode}</td><td>{x.subject}</td><td>{x.workStatus??x.status}</td><td>{new Date(x.createdAt).toLocaleDateString('pt-BR')}</td></tr>)}</tbody></table></div></section>
 <section className="production-card"><h2>Entregas disponíveis</h2>{deliveries.length?<div className="production-table"><table><thead><tr><th>Protocolo</th><th>Departamento</th><th>Competência</th><th>Documentos</th><th>Status</th><th>Ação</th></tr></thead><tbody>{deliveries.map(d=><tr key={d.id}><td>{d.deliveryCode}</td><td>{d.departmentCode}</td><td>{d.competence??'—'}</td><td>{d.items?.length ? d.items.map((item:Row) => (
   <DocumentDownload key={item.id} tenant={tenant} id={item.id} fileName={item.fileName}/>
 )) : <span>{d.documentCount} documento(s) · sem arquivo disponível</span>}</td><td>{d.status}</td><td>{d.status==='delivered'?<button disabled={busy} onClick={()=>void acknowledge(d.id)}>Confirmar recebimento</button>:'—'}</td></tr>)}</tbody></table></div>:<p className="muted">Nenhuma entrega disponível.</p>}</section>
 </>;
}
