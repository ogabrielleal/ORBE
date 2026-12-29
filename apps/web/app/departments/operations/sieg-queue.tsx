'use client';
import Link from 'next/link';
import {useState} from 'react';
import type {FiscalDocument} from '@/lib/item-analysis';
import {brl,type Tax} from './reports';
import s from './dashboard.module.css';

type Props={documents:FiscalDocument[];taxes:Tax[];month:string;assess:boolean;busy:boolean;
  review:(target:string)=>void;go:(view:string)=>void};
export function SiegQueue({documents,taxes,month,assess,busy,review,go}:Props){
  const [all,showAll]=useState(false);
  const synced=documents.filter(d=>d.synced);
  if(!synced.length)return null;
  const pending=synced.filter(d=>d.recheck||d.status==='received'||(d.cancelled&&d.status==='validated'));
  const issues=(d:FiscalDocument)=>d.analysis?.items.filter(i=>i.issues.length||i.changes.length).length??0;
  const exceptions=pending.filter(d=>d.recheck||d.cancelled||issues(d)>0);
  const ready=synced.filter(d=>d.eligible);
  const approved=taxes.filter(t=>t.status==='approved'&&ready.some(d=>d.batch===t.batch||t.covered?.includes(d.batch)));
  const selected=all||!exceptions.length?pending:exceptions;
  return <section className={s.box}>
    <header><div><h2>SIEG · Conferência fiscal</h2>
      <p>{synced.length} documentos · {pending.length} para conferir · {ready.length} validados</p>
    </div>
    {!!exceptions.length&&<button disabled={busy} onClick={()=>showAll(!all)}>{all?'Somente divergências':'Ver todas as pendências'}</button>}
    </header>
    {pending.length>0?<><p>{exceptions.length} documento(s) com divergência, nova versão ou cancelamento. Revise os itens antes de apurar.</p>
      <div className={s.rows}>{selected.slice(0,8).map(d=><button key={d.id} disabled={busy} onClick={()=>review(d.id)}>
        <span><b>{d.type} · {d.number||d.key.slice(-8)}</b> · {brl(d.gross)} · {d.date.split('-').reverse().join('/')}</span>
        <span>{d.cancelled?'Conferir cancelamento':d.recheck?'Revisar nova versão':issues(d)?'Revisar itens ('+issues(d)+')':'Conferir classificação'} →</span>
      </button>)}</div>
      {selected.length>8&&<p>Exibindo 8 de {selected.length}. A lista completa está em Documentos e lotes.</p>}
    </>:<>
      {!!ready.length&&!assess&&<button className={s.primary} disabled={busy} onClick={()=>go('assess')}>Conferir impostos</button>}
      {!!approved.length&&<p>{approved.map(t=>t.code).join(', ')} · Apuração aprovada. <Link href={'/departments/operations?module=accounting&routine=integrations&competence='+month}>Conferir integração contábil →</Link></p>}
    </>}
  </section>;
}
