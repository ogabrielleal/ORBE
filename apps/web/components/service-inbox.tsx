'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useAuth } from './auth-provider';

const names={payroll:'Pessoal',accounting:'Contábil',fiscal:'Fiscal'};
const states={new:'Novo',contacted:'Contato realizado',closed:'Encerrado'};
type Status=keyof typeof states;
type Inquiry={id:string;officeName:string;email:string;companyCount:number;departments:(keyof typeof names)[];createdAt:string;status:Status};
const endpoint='/admin/platform/service-inquiries';

export function ServiceInbox(){
  const auth=useAuth();
  const [rows,setRows]=useState<Inquiry[]>([]);
  const [filter,setFilter]=useState('all');
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const load=useCallback(async()=>{
    setBusy(true);setError('');setNotice('');
    try{setRows(await apiRequest<Inquiry[]>(endpoint,await auth.getAccessToken()));}
    catch{setRows([]);setError('Não foi possível carregar os pedidos de proposta. Tente atualizar.');}
    finally{setBusy(false);}
  },[auth.getAccessToken]);
  useEffect(()=>{void load();},[load]);
  async function update(row:Inquiry,status:Status){
    setBusy(true);setError('');setNotice('');
    try{
      await apiRequest(endpoint+'/'+row.id,await auth.getAccessToken(),{method:'PATCH',body:{status}});
      setRows(list=>list.map(r=>r.id===row.id?{...r,status}:r));
      setNotice('Situação de '+row.officeName+' atualizada para “'+states[status]+'”.');
    }catch{setError('Não foi possível alterar o pedido. Tente atualizar a lista.');}
    finally{setBusy(false);}
  }
  const visible=rows.filter(r=>filter==='all'||filter===r.status);
  const fresh=rows.filter(r=>r.status==='new').length;
  return <details className="foundation-panel">
    <summary>Pedidos de proposta do site · {busy?'Carregando…':fresh===1?'1 novo':fresh+' novos'}</summary>
    <p>Caixa comercial da plataforma, independente do escritório selecionado. A atualização de situação não envia mensagens.</p>
    <div className="engine-actions">
      <label className="engine-label">Situação do pedido<select value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="all">Todos</option>{Object.entries(states).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select></label>
      <button type="button" disabled={busy} onClick={()=>void load()}>Atualizar pedidos</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    <p role="status">{notice||(!busy&&!error&&!visible.length?'Nenhum pedido nesta seleção.':'')}</p>
    {visible.map(row=><article className="proposal-row" key={row.id}>
      <div><strong>{row.officeName}</strong><span>{row.email}</span></div>
      <div><b>{row.companyCount} {row.companyCount===1?'empresa':'empresas'}</b>
        <span>{row.departments.map(d=>names[d]).join(', ')}</span></div>
      <div><b>{states[row.status]}</b><span>{new Date(row.createdAt).toLocaleString('pt-BR')}</span></div>
      <div className="engine-actions">
        {row.status==='new'&&<button disabled={busy} onClick={()=>void update(row,'contacted')}>Marcar contato realizado</button>}
        {row.status==='closed'?<button disabled={busy} onClick={()=>void update(row,'new')}>Reabrir pedido</button>:
          <button className="secondary" disabled={busy} onClick={()=>void update(row,'closed')}>Encerrar pedido</button>}
      </div>
      <small>Protocolo {row.id}</small>
    </article>)}
  </details>;
}
