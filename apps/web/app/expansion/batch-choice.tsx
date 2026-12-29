'use client';

import s from './batch-choice.module.css';

type Payable=Record<string,any>;
const money=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const day=(value:unknown)=>value?String(value).slice(0,10).split('-').reverse().join('/'):'sem vencimento';

/** Approved bills to be paid together, with the total of what is ticked. */
export function BatchChoice({rows,chosen,change,disabled}:{rows:Payable[];chosen:string[];change:(ids:string[])=>void;disabled?:boolean}){
  const total=rows.filter(r=>chosen.includes(r.id)).reduce((sum,r)=>sum+Number(r.remainingCents??r.amountCents??0),0);
  if(!rows.length)return <p className={s.empty}>Nenhuma conta aprovada. Aprove uma conta a pagar para incluir no lote.</p>;
  return <fieldset className={s.choice} disabled={disabled}>
    <legend>Contas disponíveis</legend>
    <label className={s.all}><input type="checkbox" checked={chosen.length===rows.length} onChange={e=>change(e.target.checked?rows.map(r=>r.id):[])}/> Selecionar todas</label>
    <ul>{rows.map(row=><li key={row.id}><label>
      <input type="checkbox" checked={chosen.includes(row.id)} onChange={e=>change(e.target.checked?[...chosen,row.id]:chosen.filter(id=>id!==row.id))}/>
      <span>{row.payeeName}<small>{row.description?row.description+' · ':''}{day(row.dueDate)}</small></span>
      <strong>{money(Number(row.remainingCents??row.amountCents??0))}</strong></label></li>)}</ul>
    <p role="status">{chosen.length} de {rows.length} · Total {money(total)}</p>
  </fieldset>;
}
