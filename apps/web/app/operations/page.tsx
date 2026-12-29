'use client';
import { TaskProgress, TaskQueue } from './task-queue';
import { RecordTable } from '@/components/record-list';
import { modules } from '@/lib/navigation';
import { PageHeading, Sections, useView } from '@/components/workspace';

import {statusName,deptNames} from '../../lib/production-labels';
import { uploadDocument } from '../../lib/documents';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../components/auth-provider';
import { apiRequest } from '../../lib/api';
import { DetailDialog, Facts } from '../../components/detail-dialog';
import { displayValue } from '../../lib/display-labels';
import { DocumentDownload } from '../../components/document-download';
import { ProductionWorkspace } from '../../components/production-workspace';

type Row=Record<string,any>;
const classifications:Record<string,string>={internal:'Interno',public:'Público',confidential:'Confidencial',restricted:'Restrito'};
const mediaTypes:Record<string,string>={'application/json':'JSON','application/pdf':'PDF','application/xml':'XML','text/xml':'XML','text/plain':'Texto','text/csv':'CSV','application/zip':'ZIP','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'Excel','image/jpeg':'JPEG','image/png':'PNG'};

export default function OperationsPage() {
 const auth=useAuth();
 if(!auth.authenticated)return <main className="production-shell"><h1>{modules.tasks.title}</h1><button onClick={()=>void auth.login()}>Entrar</button></main>;
 return <main className="production-shell"><PageHeading id="tasks"/>
 <ProductionWorkspace>{tenant => <OfficeContent tenant={tenant}/>}</ProductionWorkspace>
 <footer>A situação e os prazos dependem das regras do contrato.</footer></main>;
}

function OfficeContent({tenant}:{tenant:string}) {
 const [,setPanel]=useView('tasks');
 const auth=useAuth();const [tasks,setTasks]=useState<Row[]>([]);const [selected,setSelected]=useState<Row|null>(null);const [docs,setDocs]=useState<Row[]>([]);const [message,setMessage]=useState('');const [error,setError]=useState('');const [comment,setComment]=useState('');const [file,setFile]=useState<File[]|null>(null);const [uploadRevision,setUploadRevision]=useState(0);const [busy,setBusy]=useState(false);
 const [viewing,setViewing]=useState(false);
 const [nextOffset,setNextOffset]=useState<number|null>(null);
 async function moreTasks(){
   if(busy||nextOffset===null)return;
   setBusy(true);setError('');
   try{
     const token=await auth.getAccessToken();
     const more=await apiRequest<Row[]>('/tenants/current/workflow/tasks?offset='+nextOffset,token,{tenantId:tenant});
     setTasks(previous=>[...new Map([...previous,...more].map(t=>[t.id,t])).values()]);
     setNextOffset(more.length===50?nextOffset+50:null);
   }catch{setError('Falha ao carregar mais tarefas.');}finally{setBusy(false);}
 }
 const refresh=useCallback(async(t:string)=>{if(!t)return;const token=await auth.getAccessToken();const [ts,ds]=await Promise.all([apiRequest<Row[]>('/tenants/current/workflow/tasks',token,{tenantId:t}),apiRequest<Row[]>('/tenants/current/documents',token,{tenantId:t})]);setTasks(ts);setNextOffset(ts.length===50?50:null);setDocs(ds);},[auth]);

 async function act(fn:()=>Promise<unknown>){setBusy(true);setError('');setMessage('');try{await fn();setMessage('Operação concluída.');await refresh(tenant);if(selected){const token=await auth.getAccessToken();setSelected(await apiRequest<Row>(`/tenants/current/workflow/tasks/${selected.id}`,token,{tenantId:tenant}));}}catch(e){setError(e instanceof Error?e.message:'Falha na operação.');}finally{setBusy(false);}}
 function documentAction(d:Row,rename=false){
   const status=d.status==='archived'?'active':'archived';
   const fileName=rename?window.prompt('Novo nome com a extensão original',d.fileName)?.trim():null;
   if(rename?(!fileName||fileName===d.fileName):!window.confirm((status==='active'?'Restaurar ':'Arquivar ')+d.fileName+'?'))return;
   void act(async()=>apiRequest('/tenants/current/documents/'+d.id,await auth.getAccessToken(),{tenantId:tenant,method:'PATCH',body:rename?{fileName}:{status}}));
 }
 async function upload(){
   if(!file?.length||busy)return;
   const failed:File[]=[],reasons:string[]=[];
   setBusy(true);setMessage('');setError('');
   try{
     for(const [i,item] of file.entries()){
       setMessage('Enviando '+(i+1)+' de '+file.length);
       try{
         const token=await auth.getAccessToken();
         const uploaded=await uploadDocument(item,token,tenant,selected?.departmentCode??'GENERAL');
         if(selected)await apiRequest('/tenants/current/documents/'+uploaded.id+'/link/'+selected.id,token,
           {tenantId:tenant,method:'POST',body:{relationType:selected.status==='approved'?'output':'supporting'}});
       }catch(e){failed.push(item);reasons.push(item.name+' · '+(e as Error).message);}
     }
     setFile(failed.length?failed:null);setUploadRevision(n=>n+1);
     setMessage((file.length-failed.length)+' de '+file.length+' concluído(s).'+(failed.length?' Reenvie apenas os pendentes.':''));
     await refresh(tenant);
     if(selected)setSelected(await apiRequest<Row>('/tenants/current/workflow/tasks/'+selected.id,await auth.getAccessToken(),{tenantId:tenant}));
   }catch{reasons.push('Atualize a lista para conferir os arquivos enviados.');}
   finally{setBusy(false);setError(reasons.join(' · '));}
 }
 async function openTask(id:string) {
   setBusy(true);
   setError('');
   try {
     const token=await auth.getAccessToken();
     const task=await apiRequest<Row>(`/tenants/current/workflow/tasks/${id}`,token,{tenantId:tenant});
     setSelected(task);setViewing(true);setMessage('');
     setComment('');
     setFile(null);
     setUploadRevision(n=>n+1);
   } catch (reason) {
     setError(reason instanceof Error ? reason.message : 'Não foi possível abrir a tarefa.');
   } finally {
     setBusy(false);
   }
 }
 async function changeStatus(toStatus:string){if(!selected)return;await act(async()=>{const token=await auth.getAccessToken();await apiRequest(`/tenants/current/workflow/tasks/${selected.id}/transitions`,token,{tenantId:tenant,method:'POST',body:{toStatus}});});}
 async function postComment(){if(!selected||!comment.trim())return;await act(async()=>{const token=await auth.getAccessToken();await apiRequest(`/tenants/current/workflow/tasks/${selected.id}/comments`,token,{tenantId:tenant,method:'POST',body:{message:comment}});setComment('');});}
 async function createDelivery(){if(!selected)return;const outputDocs=(selected.documents??[]).filter((d:Row)=>d.relationType==='output');if(!outputDocs.length){setError('Vincule ao menos um documento de saída à tarefa aprovada.');return;}await act(async()=>{const token=await auth.getAccessToken();await apiRequest('/tenants/current/workflow/deliveries',token,{tenantId:tenant,method:'POST',body:{establishmentId:selected.establishment_id,competence:selected.competence,departmentCode:selected.departmentCode,items:outputDocs.map((d:Row)=>({documentId:d.id,workItemId:selected.id,label:d.fileName}))}});});}
 useEffect(() => {
   void refresh(tenant).catch(e => setError(e instanceof Error ? e.message : 'Falha ao carregar dados.'));
 }, [refresh, tenant]);

 const notice=<>{error&&<div className="production-error">{error}</div>}{message&&<div className="production-success">{message}</div>}</>;
 return <>
 <p className="muted">Tarefas ({tasks.length}) · Documentos ({docs.length})</p>
 {!viewing&&notice}
 <Sections id="tasks"><section className="production-card"><h2>Fila de tarefas</h2><TaskQueue more={nextOffset===null?undefined:moreTasks} tasks={tasks} selected={selected?.id} busy={busy} open={openTask}
    refresh={async()=>{setBusy(true);try{await refresh(tenant);setError('');}catch{setError('Falha ao atualizar tarefas.');}finally{setBusy(false);}}}/></section>
 <section className="production-card"><h2>Enviar documento</h2>
 <p className="fiscal-link"><a href="/departments/operations?module=fiscal&routine=docs">Conferir itens e lotes no Fiscal →</a></p>
 <div className="ged-target">{selected?<><span>Vincular à tarefa <strong>{selected.workCode} · {selected.title}</strong> · {selected.cnpj} · {selected.status==='approved'?'Documento de entrega':'Documento de apoio'}</span>
 <button disabled={busy} onClick={()=>{setSelected(null);setFile(null);setUploadRevision(n=>n+1);setMessage('Próximo envio sem vínculo com tarefa.');}}>Desmarcar tarefa</button></>:<><span>O arquivo ficará em Documentos sem vínculo com uma tarefa.</span>
 <button disabled={busy} onClick={()=>setPanel('queue')}>Selecionar tarefa</button></>}</div>
 <p>Limite atual de 10 MB por arquivo. Formatos aceitos: PDF, XML, CSV, XLS/XLSX, ZIP, JSON, TXT, PNG e JPEG.</p><div className="inline-form"><label className="work-field"><span>Arquivo para envio</span><input type="file" multiple key={uploadRevision} disabled={busy} onChange={e=>setFile(e.target.files?.length?Array.from(e.target.files):null)}/></label>{file&&<small>{file.length} arquivo(s) na fila</small>}<button disabled={!file||busy} onClick={()=>void upload()}>{busy?'Aguarde…':selected?'Enviar e vincular':'Enviar documento'}</button>
 <button type="button" className="cancel-draft" disabled={busy||!file} onClick={()=>{setFile(null);setUploadRevision(n=>n+1);}}>Cancelar envio</button>
 </div><RecordTable name="documentos" rows={docs} extraSearch={d=>[d.id,d.mediaType,d.classification].join(' ')} columns={[
    {label:'Arquivo',text:d=>String(d.fileName??'—')},
    {label:'Tipo',text:d=>String(mediaTypes[d.mediaType]??d.mediaType??'—')},
    {label:'Tamanho',detail:true,text:d=>Math.ceil(d.byteSize/1024)+' KB',sort:d=>d.byteSize??''},
    {label:'Classificação',detail:true,text:d=>String(classifications[d.classification]??d.classification??'—')},
    {label:'Situação',text:d=>d.status==='archived'?'Arquivado':'Ativo'},
    {label:'Recebido',text:d=>new Date(d.uploadedAt).toLocaleDateString('pt-BR'),sort:d=>d.uploadedAt??''},
    {label:'Identificador',detail:true,copy:true,text:d=>String(d.id)},
    {label:'Abrir arquivo',detail:true,text:()=>'',render:d=><DocumentDownload tenant={tenant} id={d.id} fileName={d.fileName} archived={d.status==='archived'}/>},
  ]} actions={d=><><button type="button" disabled={busy} onClick={()=>documentAction(d,true)}>Renomear</button>
    <button type="button" disabled={busy} onClick={()=>documentAction(d)}>{d.status==='archived'?'Restaurar':'Arquivar'}</button></>}/></section>
 </Sections>
 {viewing&&selected&&<DetailDialog title={selected.workCode+' · '+selected.title} subtitle={[selected.establishmentName,selected.competence].filter(Boolean).join(' · ')}
  status={statusName[selected.status]??selected.status} close={()=>setViewing(false)}
  actions={<button type="button" disabled={busy} onClick={()=>setPanel('documents')}>Enviar documento para esta tarefa</button>}>
  {notice}
  <Facts items={[{label:'CNPJ',value:selected.cnpj??'—'},{label:'Departamento',value:deptNames[selected.departmentCode]??selected.departmentCode??'—'},
    {label:'Prazo',value:displayValue('dueAt',selected.dueAt)},{label:'Prioridade',value:displayValue('priority',selected.priority)}]}/>
  <TaskProgress task={selected}/>
  {!!selected.nextStatuses?.length&&<>
    <h3>Próxima etapa</h3>
    <div className="status-actions">{selected.nextStatuses.map((s:string)=><button key={s}
      disabled={busy||(s==='approved'&&selected.checklist?.some((c:Row)=>c.required&&c.status==='pending'))}
      onClick={()=>{if(s!=='cancelled'||window.confirm('Cancelar esta tarefa? Esta ação encerra o fluxo.'))void changeStatus(s);}}>
      {s==='cancelled'?'Cancelar tarefa':statusName[s]??s}</button>)}</div></>}
  <h3>Checklist</h3>{(selected.checklist??[]).map((c:Row)=><label className="check-row" key={c.id}><input type="checkbox" disabled={busy} checked={c.status!=='pending'} onChange={()=>void act(async()=>{const token=await auth.getAccessToken();await apiRequest(`/tenants/current/workflow/tasks/${selected.id}/checklist/${c.id}`,token,{tenantId:tenant,method:'PATCH',body:{status:c.status==='pending'?'completed':'pending'}});})}/>{c.title}{c.required?' *':''}</label>)}<h3>Documentos vinculados</h3>{(selected.documents??[]).map((d:Row)=><div key={d.id}><small>{d.relationType}</small><DocumentDownload tenant={tenant} id={d.id} fileName={d.fileName}/></div>)}{selected.status==='approved'&&<button disabled={busy} onClick={()=>void createDelivery()}>Publicar pacote de entrega</button>}<h3>Comentários</h3>{(selected.comments??[]).map((c:Row)=><p key={c.id}>{c.message}</p>)}<div className="inline-form"><label className="work-field"><span>Comentário</span><input value={comment} onChange={e=>setComment(e.target.value)} placeholder="Adicionar comentário ao parceiro"/></label><button disabled={busy||!comment.trim()} onClick={()=>void postComment()}>Enviar</button></div>
 </DetailDialog>}
 </>;
}
