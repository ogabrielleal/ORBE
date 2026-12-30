'use client';
import {useState} from 'react';
import {apiRequest} from '@/lib/api';
import {advanceActions,type FormData} from '@/lib/department-actions';
import {DetailDialog,Facts} from '@/components/detail-dialog';
import {useAuth} from '../../providers';
import {brl,title} from './reports';
import {cents} from './pay-tools';
import s from './dashboard.module.css';

export type AdvancePaid={id:string;competence:string;batch:string|null;dueCents:string;payment:{id:string;paidOn:string;paidCents:string;journal?:string|null}|null};
const day=(value:string)=>value.split('-').reverse().join('/');
const month=(value:string)=>value.slice(5,7)+'/'+value.slice(0,4);
const reais=(value:string)=>BigInt(value)/100n+','+String(BigInt(value)%100n).padStart(2,'0');

/** Partial anticipation already approved. The amount paid becomes a credit of ICMS in the month of the payment. */
export function Advances({rows,tenant,closed,done}:{rows:AdvancePaid[];tenant:string;closed:boolean;done:()=>void}){
  const auth=useAuth();
  const [open,select]=useState(''),[date,setDate]=useState(''),[value,setValue]=useState(''),[reason,setReason]=useState('');
  const [busy,lock]=useState(false),[error,warn]=useState('');
  if(!rows.length)return null;
  const row=rows.find(r=>r.id===open),paid=cents(value);
  function choose(next:AdvancePaid){select(next.id);setDate('');setValue(reais(next.dueCents));setReason('');warn('');}
  async function send(action:keyof typeof advanceActions,id:string,body:FormData){
    lock(true);warn('');
    try{
      await apiRequest(advanceActions[action].path.replace(':id',id),await auth.getAccessToken(),{method:'POST',tenantId:tenant,body});
      select('');done();
    }catch(e){warn(e instanceof Error?e.message:'Não foi possível registrar.');}
    finally{lock(false);}
  }
  return <><h3>Antecipação parcial</h3>
    <p>O valor pago vira crédito de ICMS no mês do pagamento.</p>
    <div className={s.gridScroll}><table aria-label="Antecipação parcial"><thead><tr><th>Mês da compra</th><th>Apurado</th><th>Pago</th><th>Crédito em</th><th>Ação</th></tr></thead>
      <tbody>{rows.map(r=><tr key={r.id}><td>{month(r.competence)}{r.batch?' · lote '+r.batch.slice(0,8):''}</td><td data-money>{brl(r.dueCents)}</td>
        <td data-money>{r.payment?brl(r.payment.paidCents):'—'}</td><td>{r.payment?month(r.payment.paidOn):'Sem pagamento'}</td>
        <td><button type="button" aria-haspopup="dialog" onClick={()=>choose(r)}>{r.payment?'Conferir':'Registrar pagamento'}</button></td></tr>)}</tbody></table></div>
    {row&&<DetailDialog title={'Antecipação parcial de '+month(row.competence)} subtitle={row.batch?'Lote '+row.batch.slice(0,8):undefined} status={row.payment?'Paga':'Sem pagamento'} keepOpen close={()=>select('')}
      actions={row.payment?<button type="button" className="secondary" disabled={busy||closed||!!row.payment.journal||reason.trim().length<5} onClick={()=>void send('undo',row.payment!.id,{reason:reason.trim()})}>Desfazer registro</button>:
        <button type="button" disabled={busy||!date||!paid||paid==='0'} onClick={()=>void send('pay',row.id,{paidOn:date,paidCents:paid!})}>Registrar pagamento</button>}>
      {error&&<p role="alert" className={s.notices}>{error}</p>}
      <Facts items={[{label:'Valor apurado',value:brl(row.dueCents)},...(row.payment?[{label:'Data do pagamento',value:day(row.payment.paidOn)},{label:'Crédito de ICMS',value:brl(row.payment.paidCents)},{label:'Contábil',value:row.payment.journal?title(row.payment.journal):'Sem lançamento'}]:[])]}/>
      {row.payment?<><p>Desfazer retira o crédito. Não é possível se o mês do pagamento já estiver fechado ou se o crédito tiver lançamento contábil sem estorno.</p>
        <label className="engine-label">Motivo<input value={reason} maxLength={1000} disabled={busy} onChange={e=>setReason(e.target.value)}/></label></>:
      <><label className="engine-label">Data do pagamento<input type="date" value={date} disabled={busy} onChange={e=>setDate(e.target.value)}/></label>
        <label className="engine-label">Valor pago, sem juros nem multa (R$)<input inputMode="decimal" value={value} disabled={busy} onChange={e=>setValue(e.target.value)}/></label>
        <p>Confira o comprovante antes de registrar. O ORBE não faz o pagamento.</p></>}
    </DetailDialog>}
  </>;
}
