'use client';

import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { toneOf } from '../lib/list-columns';
import { Icon } from './icon';
import s from './detail-dialog.module.css';

export type Step={position:number;count:number;move:(delta:number)=>void};
type Props={
  title:string;subtitle?:ReactNode;status?:string;children:ReactNode;close:()=>void;
  /** Botões do rodapé. O popup fecha depois do clique, salvo com keepOpen. */
  actions?:ReactNode;keepOpen?:boolean;step?:Step;
};

export function DetailDialog({title,subtitle,status,children,close,actions,keepOpen,step}:Props){
  const ref=useRef<HTMLDialogElement>(null),body=useRef<HTMLDivElement>(null);
  const outside=useRef(false);
  const id=useId();
  useEffect(()=>{if(ref.current&&!ref.current.open)ref.current.showModal();},[]);
  useEffect(()=>{body.current?.scrollTo(0,0);},[title]);
  const dismiss=()=>ref.current?.close();
  function afterAction(event:MouseEvent<HTMLDivElement>){
    if(!keepOpen&&event.target instanceof Element&&event.target.closest('button'))dismiss();
  }
  return <dialog ref={ref} className={s.dialog} aria-labelledby={id} onClose={close}
    onPointerDown={e=>{outside.current=e.target===ref.current;}}
    onClick={e=>{if(outside.current&&e.target===ref.current)dismiss();}}>
    <div className={s.panel}>
      <div className={s.head}>
        <div><h2 id={id}>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>
        {status&&<Status text={status}/>}
        <button type="button" className={s.close} onClick={dismiss} aria-label="Fechar detalhes"><Icon name="close"/></button>
      </div>
      <div className={s.body} ref={body} tabIndex={-1}>{children}</div>
      {(actions||(step&&step.count>1))&&<div className={s.foot}>
        {step&&step.count>1&&<nav aria-label="Navegar entre registros">
          <button type="button" disabled={step.position<=0} onClick={()=>step.move(-1)}>← Anterior</button>
          <span>{step.position+1} de {step.count}</span>
          <button type="button" disabled={step.position>=step.count-1} onClick={()=>step.move(1)}>Próximo →</button>
        </nav>}
        {actions&&<div className={s.actions} onClick={afterAction}>{actions}</div>}
      </div>}
    </div>
  </dialog>;
}

export function Status({text}:{text:string}){
  return <span className={s.status} data-tone={toneOf(text)}>{text}</span>;
}

export type Fact={label:string;value:ReactNode;copy?:string};
export function Facts({items}:{items:Fact[]}){
  return <dl className={s.facts}>{items.map((item,index)=>
    <div key={index} data-wide={(typeof item.value==='string'&&item.value.length>64)||undefined}>
      <dt>{item.label}</dt><dd>{item.value}{item.copy&&<Copy label={item.label} value={item.copy}/>}</dd>
    </div>)}</dl>;
}
export type DetailItem={
  title:string;amount?:string;tags?:string[];facts?:[label:string,value:string][];
  notes?:string[];links?:{title:string;url:string}[];
};
/** Itens de um registro. Cada um abre os próprios valores, para o popup também começar enxuto. */
export function ItemList({label,items}:{label:string;items:DetailItem[]}){
  if(!items.length)return null;
  return <section className={s.items}><h3>{label} ({items.length})</h3>
    {items.map((item,index)=><details key={index} open={items.length===1}>
      <summary><span>{item.title}</span>{!!item.notes?.length&&<small>{item.notes.length} a conferir</small>}{item.amount&&<b>{item.amount}</b>}</summary>
      <div>
        {!!item.tags?.length&&<p className={s.tags}>{item.tags.map(tag=><span key={tag}>{tag}</span>)}</p>}
        {!!item.notes?.length&&<><h4>O que conferir</h4><ul>{item.notes.map((note,i)=><li key={i}>{note}</li>)}</ul></>}
        {!!item.facts?.length&&<Facts items={item.facts.map(([label,value])=>({label,value}))}/>}
        <SourceLinks links={item.links}/>
      </div>
    </details>)}
  </section>;
}
export function SourceLinks({links}:{links?:{title:string;url:string}[]}){
  return links?.length?<><h4>Fontes para consulta</h4><ul className={s.links}>{links.map(link=>
    <li key={link.url+link.title}><a href={link.url} target="_blank" rel="noreferrer">{link.title} ↗</a></li>)}</ul></>:null;
}
function Copy({label,value}:{label:string;value:string}){
  const [done,mark]=useState(false);
  return <button type="button" className={s.copy} aria-label={'Copiar '+label}
    onClick={()=>void navigator.clipboard.writeText(value).then(()=>mark(true)).catch(()=>mark(false))}>{done?'Copiado':'Copiar'}</button>;
}

/** Clique em qualquer ponto livre da linha. O botão da linha atende teclado e leitores de tela. */
export function rowClick(open:()=>void){
  return (event:MouseEvent<HTMLElement>)=>{
    if(event.target instanceof Element&&event.target.closest('button,a,input,select,textarea,label,summary'))return;
    if(window.getSelection()?.toString())return;
    open();
  };
}
