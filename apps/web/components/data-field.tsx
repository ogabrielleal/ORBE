'use client';

import { useState } from 'react';
import type { Choice } from '../lib/choices';
import { locked, mismatched, readItems, readPairs, repeated, writeItems, writePairs, type Item, type Pair } from '../lib/data-fields';
import { Picker } from './picker';
import s from './data-field.module.css';

type Props={
  label:string;hint?:string;value:string;change:(json:string)=>void;disabled?:boolean;
  /** Names of the two columns. Without them the field is a simple list. */
  columns?:readonly [string,string];
  /** Plain list only: values come from this searchable list. */
  options?:readonly Choice[];
  item?:string;
};

/** Edits a free-form record or list as rows. The parent still holds the JSON text. */
export function DataField({label,hint,value,change,disabled,columns,options,item='Item'}:Props){
  const [sent,setSent]=useState(value);
  const [pairs,setPairs]=useState<Pair[]>(()=>readPairs(value));
  const [items,setItems]=useState<Item[]>(()=>readItems(value));
  // Another record was loaded or the form was cleared.
  if(sent!==value){setSent(value);setPairs(readPairs(value));setItems(readItems(value));}
  function send(json:string){setSent(json);change(json);}
  function editPairs(next:Pair[]){setPairs(next);send(writePairs(next));}
  function editItems(next:Item[]){setItems(next);send(writeItems(next));}
  const swap=<T,>(rows:readonly T[],index:number,row:T)=>rows.map((old,i)=>i===index?row:old);
  const without=<T,>(rows:readonly T[],index:number)=>rows.filter((_,i)=>i!==index);
  const remove=(name:string,run:()=>void)=><button type="button" className={s.remove} disabled={disabled} aria-label={'Remover '+name} title="Remover" onClick={run}>×</button>;

  if(mismatched(value,!columns))return <fieldset className={s.field}><legend>{label}</legend>
    <p>Este registro foi salvo em outro formato e será mantido como está.</p><pre>{value}</pre></fieldset>;

  return <fieldset className={s.field} disabled={disabled}>
    <legend>{label}</legend>
    {hint&&<p>{hint}</p>}
    {columns?<>
      {pairs.map((row,index)=>{
        const twice=repeated(pairs,index),name=row.key||'linha '+(index+1);
        return <div className={s.row} key={index}>
          <label className="work-field"><span>{columns[0]}</span>
            <input value={row.key} maxLength={160} required={!!row.text} readOnly={locked(row)} aria-invalid={twice||undefined}
              ref={el=>{el?.setCustomValidity(twice?'Este nome já foi usado em outra linha.':'');}}
              onChange={e=>editPairs(swap(pairs,index,{...row,key:e.target.value}))}/></label>
          <label className="work-field"><span>{columns[1]}</span>
            <input value={row.text} maxLength={2000} readOnly={locked(row)} title={locked(row)?'Conteúdo estruturado, mantido como foi salvo':undefined}
              onChange={e=>editPairs(swap(pairs,index,{...row,text:e.target.value}))}/></label>
          {remove(name,()=>editPairs(without(pairs,index)))}
          {twice&&<small role="alert">Este nome já foi usado em outra linha.</small>}
        </div>;})}
      <button type="button" className={s.add} disabled={disabled} onClick={()=>setPairs([...pairs,{key:'',text:''}])}>Adicionar linha</button>
    </>:options?<>
      {items.length>0&&<ul className={s.chosen}>{items.map((row,index)=>{
        const text=options.find(o=>o.value===row.text)?.text??row.text;
        return <li key={index}><span>{text}</span>{remove(text,()=>editItems(without(items,index)))}</li>;})}</ul>}
      <Picker label={'Adicionar '+item} value="" options={options} disabled={disabled}
        change={code=>{if(code&&!items.some(i=>i.text===code))editItems([...items,{text:code}]);}}/>
    </>:<>
      {items.map((row,index)=><div className={s.row+' '+s.single} key={index}>
        <label className="work-field"><span>{item} {index+1}</span>
          <input value={row.text} maxLength={2000} readOnly={locked(row)} onChange={e=>editItems(swap(items,index,{...row,text:e.target.value}))}/></label>
        {remove(item+' '+(index+1),()=>editItems(without(items,index)))}</div>)}
      <button type="button" className={s.add} disabled={disabled} onClick={()=>setItems([...items,{text:''}])}>Adicionar</button>
    </>}
  </fieldset>;
}
