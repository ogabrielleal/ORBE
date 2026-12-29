'use client';

import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { loadList, searchChoices, type Choice, type LocalList } from '../lib/choices';
import s from './picker.module.css';

type Props={
  label:string;value:string;change:(value:string)=>void;options:readonly Choice[];
  /** Accepts a value outside the list. Always on when the list is empty, so a missing list never blocks the form. */
  free?:boolean;required?:boolean;disabled?:boolean;hint?:string;placeholder?:string;
};

/** Field with a searchable list: click to see the options or type part of the name or code. */
export function Picker({label,value,change,options,free,required,disabled,hint,placeholder}:Props){
  const id=useId();
  const [query,setQuery]=useState<string|null>(null),[open,setOpen]=useState(false),[at,setAt]=useState(0);
  const known=options.find(o=>o.value===value),open_=open&&!disabled;
  const typed=free||!options.length;
  const shown=open_?searchChoices(options,query??''):[];
  const current=Math.min(at,shown.length-1);
  useEffect(()=>{if(open_&&current>=0)document.getElementById(id+current)?.scrollIntoView({block:'nearest'});},[open_,current,id]);
  function close(){setOpen(false);setQuery(null);setAt(0);}
  function choose(option:Choice){change(option.value);close();}
  function leave(){
    if(query!==null){
      const text=query.trim(),exact=options.find(o=>o.value.toLowerCase()===text.toLowerCase()||o.text.toLowerCase()===text.toLowerCase());
      if(!text)change('');else if(exact)change(exact.value);else if(typed)change(text);
    }
    close();
  }
  function key(event:KeyboardEvent<HTMLInputElement>){
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      if(!open_)setOpen(true);
      else if(shown.length)setAt((current+(event.key==='ArrowDown'?1:-1)+shown.length)%shown.length);
    }else if(event.key==='Enter'&&open_&&shown[current]&&(query!==null||at>0)){event.preventDefault();choose(shown[current]);}
    else if(event.key==='Escape'&&open_){event.preventDefault();event.stopPropagation();close();}
  }
  return <div className={'engine-label '+s.field}>
    <label htmlFor={id}>{label}{required&&<b aria-hidden="true"> *</b>}</label>
    <input id={id} role="combobox" autoComplete="off" aria-expanded={open_} aria-controls={id+'list'} aria-autocomplete="list"
      aria-activedescendant={open_&&current>=0?id+current:undefined} required={required} disabled={disabled} maxLength={80}
      placeholder={placeholder??(options.length?'Escolher ou buscar':'Informe o código')} value={query??known?.text??value}
      onFocus={e=>e.currentTarget.select()} onClick={()=>setOpen(true)} onBlur={leave} onKeyDown={key}
      onChange={e=>{setQuery(e.target.value);setAt(0);setOpen(true);}}/>
    {open_&&options.length>0&&<ul id={id+'list'} role="listbox" aria-label={label} className={s.list} onMouseDown={e=>e.preventDefault()}>
      {shown.map((option,index)=><li key={option.value} id={id+index} role="option" aria-selected={option.value===value}
        data-active={index===current||undefined} onClick={()=>choose(option)}>
        <span>{option.text}</span>{option.hint&&<small>{option.hint}</small>}</li>)}
      {!shown.length&&<li role="option" aria-selected={false} aria-disabled="true">{typed?'O texto digitado será usado.':'Nada encontrado. Confira a busca.'}</li>}
    </ul>}
    {hint?<small>{hint}</small>:value&&!known&&options.length>0&&!free?<small>O valor salvo não está na lista atual.</small>:null}
  </div>;
}

/** Local official list. Nothing is downloaded while `on` is false. */
export function useLocalList(name:LocalList,on=true):readonly Choice[]{
  const [list,set]=useState<readonly Choice[]>([]);
  useEffect(()=>{
    if(!on)return;
    let alive=true;
    loadList(name).then(rows=>{if(alive)set(rows);}).catch(()=>{});
    return ()=>{alive=false;};
  },[name,on]);
  return list;
}
export const useCities=()=>useLocalList('cities');
