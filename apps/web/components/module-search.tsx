'use client';

import Link from 'next/link';
import { useRef, useState, type RefObject } from 'react';
import { actions } from '../lib/department-actions';
import { directory, findDestinations, modules, processLabel, type Destination } from '../lib/navigation';
import { navigation } from '../app/departments/operations/routines';
import { Icon } from './icon';
import s from './workspace.module.css';

const internal=directory(false);
const client=directory(true);
const destinations:Destination[]=[
  ...internal,
  ...(['fiscal','accounting','payroll'] as const).flatMap(id=>navigation(id).slice(1).map(section=>({
    id, title:section.name, context:modules[id].title, href:modules[id].href+'&routine='+section.id
  }))),
  ...Object.entries(actions).map(([key,{label}])=>({
    id:'processes' as const, title:processLabel(label), context:modules.processes.title,
    keywords:label, href:modules.processes.href+'?view='+key
  })).filter(item=>item.href!==modules.corporate.href)
];

export function ModuleSearch({dialog,customer}:{dialog:RefObject<HTMLDialogElement|null>;customer:boolean}){
  const [text,setText]=useState('');
  const [index,setIndex]=useState(0);
  const results=useRef<HTMLDivElement>(null);
  const matches=text.trim()?findDestinations(customer?client:destinations,text):
    (customer?client:internal).filter(item=>modules[item.id].href===item.href);
  const reset=()=>{setText('');setIndex(0);};
  function move(next:number){
    setIndex(next);
    results.current?.children[next]?.scrollIntoView({block:'nearest'});
  }
  return <dialog className={s.finder} ref={dialog} aria-label="Buscar módulo ou ação"
    onClose={reset} onClick={e=>{if(e.target===dialog.current)dialog.current?.close();}}>
    <div>
      <div className={s.inputRow}><Icon name="search" size={22}/>
        <input autoFocus placeholder="Buscar módulo ou ação" aria-label="Pesquisar módulo" value={text}
          role="combobox" aria-controls="matches" aria-expanded="true" aria-autocomplete="list"
          aria-activedescendant={matches[index]?'match-'+index:undefined}
          onChange={e=>{setText(e.target.value);move(0);}}
          onKeyDown={e=>{
            if(!matches.length||e.nativeEvent.isComposing)return;
            if(e.key==='Enter'){e.preventDefault();results.current?.querySelectorAll('a')[index]?.click();}
            if(e.key==='ArrowDown'||e.key==='ArrowUp'){
              e.preventDefault();move((index+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length);
            }
          }}/>
        <button aria-label="Fechar busca" onClick={()=>dialog.current?.close()}><Icon name="close"/></button>
      </div>
      <p role="status">{!text.trim()?'Módulos':!matches.length?'Nenhum resultado. Tente outro termo.':
        matches.length===1?'1 resultado':matches.length+' resultados'}</p>
      <div id="matches" ref={results} role="listbox" aria-label="Resultados" className={s.results}>
        {matches.map(({id,href,title,context},i)=>
          <Link href={href} prefetch={false} key={href} id={'match-'+i} role="option" aria-selected={i===index}
            tabIndex={-1} onClick={()=>dialog.current?.close()}>
            <Icon name={modules[id].icon}/><span>{title}<small>{context}</small></span><Icon name="arrow" size={16}/>
          </Link>)}
      </div>
    </div>
  </dialog>;
}
