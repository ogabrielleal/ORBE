'use client';
import {statusName,deptNames} from '../../lib/production-labels';
import s from '../servicos/public.module.css';
import { Sections } from '../../components/workspace';
import { uploadDocument } from '../../lib/documents';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../components/auth-provider';
import { apiRequest } from '../../lib/api';
import { DocumentDownload } from '../../components/document-download';
import { ProductionWorkspace } from '../../components/production-workspace';

type Row=Record<string,any>;
type Service={code:string;department:string;name:string};


export default function PartnerPortalPage() {
 const auth=useAuth();
 if(!auth.authenticated)return <main className={s.entry}>
   <section>
     <a href="/servicos"><img alt="ORBE" width="108" height="45" src="/orbe-logo.png"/></a>
     <h1>Área do cliente</h1>
     <p>Acesse as solicitações do seu escritório, acompanhe protocolos e baixe as entregas disponíveis.</p>
     <button className={s.primary} onClick={()=>void auth.login()}>Entrar no portal <span aria-hidden="true">→</span></button>
     <details><summary>Precisa de ajuda para entrar?</summary>
       <p>Use o e-mail vinculado ao seu escritório. Para solicitar acesso ou redefinir a senha, fale com o administrador do seu escritório.</p>
     </details>
     <a href="/servicos">Conhecer os serviços do ORBE ↗</a>
   </section>
 </main>;
 return <main className="production-shell"><header className="production-header"><div><div className="eyebrow">ORBE ERP · PORTAL DO CLIENTE</div><h1>Central de solicitações</h1><p>Envie demandas, acompanhe protocolos e consulte entregas da sua carteira.</p></div><button onClick={()=>void auth.logout()}>Sair</button></header>
 <ProductionWorkspace>{tenant => <OfficeContent tenant={tenant}/>}</ProductionWorkspace>
 <footer>ORBE ERP · Portal do cliente · Os prazos operacionais seguem contrato e calendário aplicável.</footer></main>;
}

function OfficeContent({tenant}:{tenant:string}) {
 const auth=useAuth();  const [establishments,setEstablishments]=useState<Row[]>([]); const [items,setItems]=useState<Row[]>([]); const [notifications,setNotifications]=useState<Row[]>([]); const [deliveries,setDeliveries]=useState<Row[]>([]); const [message,setMessage]=useState(''); const [error,setError]=useState(''); const [busy,setBusy]=useState(false); const [files,setFiles]=useState<File[]>([]); const [uploadRevision,setUploadRevision]=useState(0);
 const [form,setForm]=useState({establishmentId:'',departmentCode:'',serviceCode:'',competence:new Date().toISOString().slice(0,7),subject:'',description:'',priority:'normal'});
 const [problems,setProblems]=useState<string[]>([]);
 const [loaded,setLoaded]=useState(false);
 const refresh=useCallback(async(t:string)=>{
   if(!t)return;
   const token=await auth.getAccessToken();
   const failed:string[]=[];
   async function get(path:string,area:string){
     try{return await apiRequest<Row[]>('/tenants/current/'+path,token,{tenantId:t});}
     catch{failed.push(area);return [];}
   }
   const [options,requests,alerts,documents]=await Promise.all([
     get('portal/intake-options','empresas e serviços'),get('portal/intake','protocolos'),
     get('portal/notifications','notificações'),get('workflow/deliveries','entregas')
   ]);
   setEstablishments(options);setItems(requests);setNotifications(alerts);setDeliveries(documents);
   setProblems(failed);setLoaded(true);
 },[auth]);
 const office=establishments.find(e=>e.id===form.establishmentId);
 const services:Service[]=office?.services??[];
 const available=services.filter(s=>s.department===form.departmentCode);
 function selectDepartment(department:string){
   const matching=services.filter(s=>s.department===department);
   setForm({...form,departmentCode:department,serviceCode:department==='GENERAL'?'GERAL':matching.length===1?matching[0]!.code:''});
 }
 const ready=!!office&&(form.departmentCode==='GENERAL'||available.some(s=>s.code===form.serviceCode));
 async function markRead(id:string){
   setBusy(true);setError('');setMessage('');
   try{
     const update=await apiRequest<Row>('/tenants/current/portal/notifications/'+id+'/read',await auth.getAccessToken(),{tenantId:tenant,method:'POST'});
     setNotifications(list=>list.map(n=>n.id===id?{...n,readAt:update.readAt}:n));
     setMessage('Notificação marcada como lida.');
   }catch{setError('Não foi possível marcar a notificação como lida.');}
   finally{setBusy(false);}
 }
 async function submit(e:React.FormEvent){e.preventDefault();if(busy||!ready)return;setBusy(true);setError('');setMessage('');try{const token=await auth.getAccessToken();
 const documentIds: string[] = [];
 for (const file of files) {
   const uploaded = await uploadDocument(file, token, tenant, form.departmentCode);
   documentIds.push(uploaded.id);
 }
 const created=await apiRequest<{requestCode:string}>('/tenants/current/portal/intake', token, {
   tenantId: tenant, method: 'POST', idempotencyKey: crypto.randomUUID(), body: { ...form, documentIds }
 });
 setFiles([]); setUploadRevision(n=>n+1);
 setMessage('Protocolo '+created.requestCode+' registrado. Acompanhe na aba Protocolos.');setForm(x=>({...x,subject:'',description:''}));await refresh(tenant);}catch(e){setError(e instanceof Error?e.message:'Não foi possível registrar.');}finally{setBusy(false);}}
 async function acknowledge(id:string){setBusy(true);setError('');try{const token=await auth.getAccessToken();await apiRequest(`/tenants/current/workflow/deliveries/${id}/acknowledge`,token,{tenantId:tenant,method:'POST'});setMessage('Recebimento confirmado.');await refresh(tenant);}catch(e){setError(e instanceof Error?e.message:'Não foi possível confirmar.');}finally{setBusy(false);}}
 useEffect(() => {
   void refresh(tenant).catch(e => setError(e instanceof Error ? e.message : 'Falha ao carregar dados.'));
 }, [refresh, tenant]);

 return <>
 {!loaded&&!error&&<p role="status">Carregando o portal…</p>}
 {problems.length>0&&<p role="alert" className="production-error">Não foi possível consultar {problems.join(', ')}. Confira suas permissões. <button disabled={busy} onClick={()=>void refresh(tenant).catch(()=>setError('Falha ao atualizar.'))}>Tentar novamente</button></p>}
 {error&&<div role="alert" className="production-error">{error}</div>}{message&&<div role="status" className="production-success">{message}</div>}
 <Sections name="Portal do cliente" names={['Nova solicitação','Notificações','Protocolos','Entregas']}><section className="production-card"><h2>Nova solicitação</h2>{loaded&&!establishments.length&&!problems.includes('empresas e serviços')&&<p className="production-note">Não há CNPJ ativo neste escritório. Solicite o cadastro ao administrador para liberar o envio.</p>}<form onSubmit={submit} className="production-form">
 <label>Estabelecimento<select required disabled={busy||!establishments.length} value={form.establishmentId} onChange={e=>setForm({...form,establishmentId:e.target.value,departmentCode:'',serviceCode:''})}>
   <option value="">Selecione o CNPJ</option>
   {establishments.map(x=><option key={x.id} value={x.id}>{x.cnpj} · {x.legalName}</option>)}
 </select></label>
 <label>Departamento<select required disabled={busy||!office} value={form.departmentCode} onChange={e=>selectDepartment(e.target.value)}>
   <option value="">Selecione o departamento</option>
   {Object.entries(deptNames).filter(([id])=>id==='GENERAL'||services.some(s=>s.department===id)).map(([id,label])=><option key={id} value={id}>{label}</option>)}
 </select></label>
 {office&&!services.length&&<p className="wide">Este CNPJ não tem serviços departamentais disponíveis. Para consultar a cobertura, use a opção Geral.</p>}
 <label>Serviço<select required disabled={busy||!form.departmentCode||form.departmentCode==='GENERAL'} value={form.serviceCode} onChange={e=>setForm({...form,serviceCode:e.target.value})}>
   <option value="">Selecione o serviço</option>
   {form.departmentCode==='GENERAL'?<option value="GERAL">Solicitação geral</option>:available.map(service=><option key={service.code} value={service.code}>{service.name} · {service.code}</option>)}
 </select></label><label>Competência<input type="month" value={form.competence} onChange={e=>setForm({...form,competence:e.target.value})}/></label>
 <label>Assunto<input required minLength={3} maxLength={180} value={form.subject} onChange={e=>setForm({...form,subject:e.target.value})}/></label><label>Prioridade<select value={form.priority} onChange={e=>setForm({...form,priority:e.target.value})}><option value="normal">Normal</option><option value="high">Alta</option><option value="critical">Crítica</option></select></label>
 <label className="wide">Descrição<textarea rows={4} maxLength={4000} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label><label className="wide">Documentos de suporte<input type="file" key={uploadRevision} disabled={busy} multiple onChange={e=>setFiles(Array.from(e.target.files??[]))}/><small>Até 10 MB por arquivo; PDFs, XML, planilhas, CSV, ZIP, imagens e TXT.</small></label><button disabled={busy||!tenant||!ready}>{busy?'Enviando...':'Registrar solicitação'}</button>
 <button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setForm({establishmentId:'',departmentCode:'',serviceCode:'',competence:new Date().toISOString().slice(0,7),subject:'',description:'',priority:'normal'});setFiles([]);setUploadRevision(n=>n+1);setError('');setMessage('Rascunho descartado.');}}>Cancelar edição</button></form><p className="production-note">O envio cria um protocolo e uma tarefa de triagem. Os serviços departamentais disponíveis seguem a cobertura do contrato de cada CNPJ.</p></section>
 <section className="production-card"><h2>Notificações</h2>{notifications.length?notifications.map(n=><article className="production-row" key={n.id}><strong>{n.title}</strong><p>{n.body}</p><small>{new Date(n.createdAt).toLocaleString('pt-BR')}</small>{n.readAt?<p>Lida</p>:<button disabled={busy} onClick={()=>void markRead(n.id)}>Marcar como lida</button>}</article>):<p className="muted">Nenhuma notificação.</p>}</section>
 <section className="production-card"><h2>Solicitações e protocolos</h2><div className="production-table"><table><thead><tr><th>Protocolo</th><th>CNPJ</th><th>Departamento</th><th>Assunto</th><th>Status</th><th>Data</th></tr></thead><tbody>{items.map(x=><tr key={x.id}><td>{x.requestCode}</td><td>{x.cnpj}</td><td>{deptNames[x.departmentCode]??x.departmentCode}</td><td>{x.subject}</td><td>{statusName[x.workStatus??x.status]??x.workStatus??x.status}</td><td>{new Date(x.createdAt).toLocaleDateString('pt-BR')}</td></tr>)}</tbody></table></div></section>
 <section className="production-card"><h2>Entregas disponíveis</h2>{deliveries.length?<div className="production-table"><table><thead><tr><th>Protocolo</th><th>Departamento</th><th>Competência</th><th>Documentos</th><th>Status</th><th>Ação</th></tr></thead><tbody>{deliveries.map(d=><tr key={d.id}><td>{d.deliveryCode}</td><td>{deptNames[d.departmentCode]??d.departmentCode}</td><td>{d.competence??'—'}</td><td>{d.items?.length ? d.items.map((item:Row) => (
   <DocumentDownload key={item.id} tenant={tenant} id={item.id} fileName={item.fileName}/>
 )) : <span>{d.documentCount} documento(s) · sem arquivo disponível</span>}</td><td>{statusName[d.status]??d.status}</td><td>{d.status==='delivered'?<button disabled={busy} onClick={()=>void acknowledge(d.id)}>Confirmar recebimento</button>:'—'}</td></tr>)}</tbody></table></div>:<p className="muted">Nenhuma entrega disponível.</p>}</section>
 </Sections>
 </>;
}
