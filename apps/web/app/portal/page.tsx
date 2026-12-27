'use client';
import { RecordTable, RecordList } from '@/components/record-list';
import { PageHeading, Sections } from '@/components/workspace';

import {statusName,deptNames} from '../../lib/production-labels';
import s from '../servicos/public.module.css';
import { uploadDocument } from '../../lib/documents';
import { useCallback, useEffect, useRef, useState } from 'react';
import { beginIntakeAttempt, uploadIntakeFiles, type IntakeAttempt } from '../../lib/intake-attempt';
import { useAuth } from '../../components/auth-provider';
import { apiRequest } from '../../lib/api';
import { DocumentDownload } from '../../components/document-download';
import { ProductionWorkspace } from '../../components/production-workspace';

type Row=Record<string,any>;
type Service={code:string;department:string;name:string};


export default function PartnerPortalPage() {
 const auth=useAuth();
 const [switchState,setSwitchState]=useState({busy:false,pending:false,dirty:false});
 if(!auth.authenticated)return <main className={s.entry}>
   <section>
     <a href="/servicos"><img alt="ORBE" width="108" height="45" src="/orbe-logo.png"/></a>
     <h1>Portal do cliente</h1>
     <p>Acesse as solicitações do seu escritório, acompanhe protocolos e baixe as entregas disponíveis.</p>
     <button className={s.primary} onClick={()=>void auth.login()}>Entrar no portal <span aria-hidden="true">→</span></button>
     <details><summary>Precisa de ajuda para entrar?</summary>
       <p>Use o e-mail vinculado ao seu escritório. Para solicitar acesso ou redefinir a senha, fale com o administrador do seu escritório.</p>
     </details>
     <a href="/servicos">Conhecer os serviços do ORBE ↗</a>
   </section>
 </main>;
 return <main className="production-shell"><PageHeading id="portal"/>
 <ProductionWorkspace switchDisabled={switchState.busy||switchState.pending} confirmSwitch={()=>!switchState.dirty||window.confirm("Há um rascunho de solicitação. Trocar de escritório e descartar apenas este rascunho?")}>{tenant => <OfficeContent tenant={tenant} onSwitchState={setSwitchState}/>}</ProductionWorkspace>
 <footer>ORBE ERP · Portal do cliente · Os prazos operacionais seguem contrato e calendário aplicável.</footer></main>;
}

function OfficeContent({tenant,onSwitchState}:{tenant:string;onSwitchState:(value:{busy:boolean;pending:boolean;dirty:boolean})=>void}) {
 const auth=useAuth();  const [establishments,setEstablishments]=useState<Row[]>([]); const [items,setItems]=useState<Row[]>([]); const [notifications,setNotifications]=useState<Row[]>([]); const [deliveries,setDeliveries]=useState<Row[]>([]); const [message,setMessage]=useState(''); const [error,setError]=useState(''); const [busy,setBusy]=useState(false); const [files,setFiles]=useState<File[]>([]); const [uploadRevision,setUploadRevision]=useState(0);
 const [form,setForm]=useState({establishmentId:'',departmentCode:'',serviceCode:'',competence:new Date().toISOString().slice(0,7),subject:'',description:'',priority:'normal'});
 const [attemptPending,setAttemptPending]=useState(false);
 const attemptRef=useRef<IntakeAttempt<typeof form,File>|null>(null);
 const submitLock=useRef(false);
 const formLocked=busy||attemptPending;
 useEffect(()=>{onSwitchState({busy,pending:attemptPending,dirty:Boolean(form.establishmentId||form.subject||form.description||files.length)});},[busy,attemptPending,form,files,onSwitchState]);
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
 async function submit(e:React.FormEvent){
   e.preventDefault();if(busy||submitLock.current||(!attemptRef.current&&!ready))return;
   submitLock.current=true;setBusy(true);setError("");setMessage("");
   const attempt=attemptRef.current??beginIntakeAttempt(form,files);
   attemptRef.current=attempt;setAttemptPending(true);
   try{
     const token=await auth.getAccessToken();
     const documentIds=await uploadIntakeFiles(attempt,file=>uploadDocument(file,token,tenant,attempt.draft.departmentCode));
     const created=await apiRequest<{requestCode:string}>("/tenants/current/portal/intake",token,{
       tenantId:tenant,method:"POST",idempotencyKey:attempt.key,body:{...attempt.draft,documentIds}
     });
     attemptRef.current=null;setAttemptPending(false);setFiles([]);setUploadRevision(n=>n+1);
     setMessage("Protocolo "+created.requestCode+" registrado. Acompanhe na aba Protocolos.");
     setForm(x=>({...x,subject:"",description:""}));
     try{await refresh(tenant);}catch{setError("O protocolo foi registrado. Atualize a consulta para conferir os dados.");}
   }catch(e){const reason=e instanceof Error?e.message:"Falha na conexão.";setError("Envio não confirmado. Tente novamente com o mesmo rascunho, sem criar outro pedido. "+reason);}
   finally{submitLock.current=false;setBusy(false);}
 }
 async function acknowledge(id:string){setBusy(true);setError('');try{const token=await auth.getAccessToken();await apiRequest(`/tenants/current/workflow/deliveries/${id}/acknowledge`,token,{tenantId:tenant,method:'POST'});setMessage('Recebimento confirmado.');await refresh(tenant);}catch(e){setError(e instanceof Error?e.message:'Não foi possível confirmar.');}finally{setBusy(false);}}
 useEffect(() => {
   void refresh(tenant).catch(e => setError(e instanceof Error ? e.message : 'Falha ao carregar dados.'));
 }, [refresh, tenant]);

 return <>
 {!loaded&&!error&&<p role="status">Carregando o portal…</p>}
 {problems.length>0&&<p role="alert" className="production-error">Não foi possível consultar {problems.join(', ')}. Confira suas permissões. <button disabled={busy} onClick={()=>void refresh(tenant).catch(()=>setError('Falha ao atualizar.'))}>Tentar novamente</button></p>}
 {error&&<div role="alert" className="production-error">{error}</div>}{message&&<div role="status" className="production-success">{message}</div>}
 <Sections id="portal"><section className="production-card"><h2>Nova solicitação</h2>{loaded&&!establishments.length&&!problems.includes('empresas e serviços')&&<p className="production-note">Não há CNPJ ativo neste escritório. Solicite o cadastro ao administrador para liberar o envio.</p>}<form onSubmit={submit} className="production-form">
 <label>Estabelecimento<select required disabled={formLocked||!establishments.length} value={form.establishmentId} onChange={e=>setForm({...form,establishmentId:e.target.value,departmentCode:'',serviceCode:''})}>
   <option value="">Selecione o CNPJ</option>
   {establishments.map(x=><option key={x.id} value={x.id}>{x.cnpj} · {x.legalName}</option>)}
 </select></label>
 <label>Departamento<select required disabled={formLocked||!office} value={form.departmentCode} onChange={e=>selectDepartment(e.target.value)}>
   <option value="">Selecione o departamento</option>
   {Object.entries(deptNames).filter(([id])=>id==='GENERAL'||services.some(s=>s.department===id)).map(([id,label])=><option key={id} value={id}>{label}</option>)}
 </select></label>
 {office&&!services.length&&<p className="wide">Este CNPJ não tem serviços departamentais disponíveis. Para consultar a cobertura, use a opção Geral.</p>}
 <label>Serviço<select required disabled={formLocked||!form.departmentCode||form.departmentCode==='GENERAL'} value={form.serviceCode} onChange={e=>setForm({...form,serviceCode:e.target.value})}>
   <option value="">Selecione o serviço</option>
   {form.departmentCode==='GENERAL'?<option value="GERAL">Solicitação geral</option>:available.map(service=><option key={service.code} value={service.code}>{service.name} · {service.code}</option>)}
 </select></label><label>Competência<input type="month" value={form.competence} disabled={formLocked} onChange={e=>setForm({...form,competence:e.target.value})}/></label>
 <label>Assunto<input required minLength={3} maxLength={180} value={form.subject} disabled={formLocked} onChange={e=>setForm({...form,subject:e.target.value})}/></label><label>Prioridade<select value={form.priority} disabled={formLocked} onChange={e=>setForm({...form,priority:e.target.value})}><option value="normal">Normal</option><option value="high">Alta</option><option value="critical">Crítica</option></select></label>
 <label className="wide">Descrição<textarea rows={4} maxLength={4000} value={form.description} disabled={formLocked} onChange={e=>setForm({...form,description:e.target.value})}/></label><label className="wide">Documentos de suporte<input type="file" key={uploadRevision} disabled={formLocked} multiple onChange={e=>setFiles(Array.from(e.target.files??[]))}/><small>Até 10 MB por arquivo; PDFs, XML, planilhas, CSV, ZIP, imagens e TXT.</small></label><div className="work-actions"><button disabled={busy||!tenant||(!attemptPending&&!ready)}>{busy?'Enviando...':attemptPending?'Tentar novamente':'Registrar solicitação'}</button>
 <button type="button" className="cancel-draft" disabled={busy} onClick={()=>{if(attemptPending&&!window.confirm("O envio anterior pode ter sido recebido. Confira os protocolos antes de registrar outro pedido. Descartar o rascunho e manter os arquivos que já foram enviados?"))return;attemptRef.current=null;setAttemptPending(false);setForm({establishmentId:'',departmentCode:'',serviceCode:'',competence:new Date().toISOString().slice(0,7),subject:'',description:'',priority:'normal'});setFiles([]);setUploadRevision(n=>n+1);setError('');setMessage('Rascunho descartado.');}}>Cancelar edição</button></div></form><p className="production-note">O envio cria um protocolo e uma tarefa de triagem. Os serviços departamentais disponíveis seguem a cobertura do contrato de cada CNPJ.</p></section>
 <section className="production-card"><h2>Notificações</h2>{notifications.length?<RecordList name="notificações" rows={notifications} describe={n=>[n.title,n.body].join(" ")} facet={n=>n.readAt?"Lida":"Não lida"} facetLabel="Leitura">{n=><article className="production-row" key={n.id}><strong>{n.title}</strong><p>{n.body}</p><small>{new Date(n.createdAt).toLocaleString('pt-BR')}</small>{n.readAt?<p>Lida</p>:<button disabled={busy} onClick={()=>void markRead(n.id)}>Marcar como lida</button>}</article>}</RecordList>:<p className="muted">Nenhuma notificação.</p>}</section>
 <section className="production-card"><h2>Solicitações e protocolos</h2><RecordTable name="protocolos" rows={items} columns={[
    {label:'Protocolo',text:x=>String(x.requestCode??'—')},
    {label:'CNPJ',text:x=>String(x.cnpj??'—')},
    {label:'Departamento',text:x=>String(deptNames[x.departmentCode]??x.departmentCode??'—')},
    {label:'Assunto',text:x=>String(x.subject??'—')},
    {label:'Situação',text:x=>String(statusName[x.workStatus??x.status]??x.workStatus??x.status??'—')},
    {label:'Data',text:x=>new Date(x.createdAt).toLocaleDateString('pt-BR'),sort:x=>x.createdAt??''},
  ]}/></section>
 <section className="production-card"><h2>Entregas disponíveis</h2>{deliveries.length?<RecordTable name="entregas" rows={deliveries} columns={[
    {label:'Protocolo',text:d=>String(d.deliveryCode??'—')},
    {label:'Departamento',text:d=>String(deptNames[d.departmentCode]??d.departmentCode??'—')},
    {label:'Competência',text:d=>String(d.competence??'—'),sort:d=>d.competence??''},
    {label:'Documentos',text:d=>String(d.items?.map((file:Row)=>file.fileName).join(" ")??'—'),render:d=>d.items?.length ? d.items.map((item:Row) => (
   <DocumentDownload key={item.id} tenant={tenant} id={item.id} fileName={item.fileName}/>
 )) : <span>{d.documentCount} documento(s) · sem arquivo disponível</span>},
    {label:'Situação',text:d=>String(statusName[d.status]??d.status??'—')},
  ]} actions={d=>d.status==='delivered'?<button disabled={busy} onClick={()=>void acknowledge(d.id)}>Confirmar recebimento</button>:'—'}/>:<p className="muted">Nenhuma entrega disponível.</p>}</section>
 </Sections>
 </>;
}
