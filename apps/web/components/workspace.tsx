'use client';

import { Suspense, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from './auth-provider';
import { Icon } from './icon';
import { activeModule, clientGroup, groups, hasViews, modules, selectedView, views,
  type ModuleId, type WithViews, type View } from '../lib/navigation';
import { enterScreen, leaveScreen } from '../lib/web-times';
import { useClientOnly } from '../lib/client-mode';
import { ModuleSearch } from './module-search';
import s from './workspace.module.css';

export function Workspace({children}:{children:ReactNode}){
  return <Suspense fallback={null}><Navigation>{children}</Navigation></Suspense>;
}

function Menu({customer,current,close}:{customer:boolean;current?:ModuleId;close?:()=>void}){
  const [expanded,setExpanded]=useState<ModuleId>();
  const query=useSearchParams();
  const uid=useId();
  const ref=useRef<HTMLElement>(null);
  useEffect(()=>{
    const menu=ref.current;
    const link=menu?.querySelector<HTMLElement>('[aria-current=page]');
    if(!link||!menu)return;
    const bounds=menu.getBoundingClientRect(), item=link.getBoundingClientRect();
    if(item.bottom>bounds.bottom||item.top<bounds.top)menu.scrollTop+=item.top-bounds.top-24;
  },[current]);
  return <nav ref={ref} className={s.menu} aria-label="Módulos do sistema">
    {(customer?[clientGroup]:groups).map(group=><section key={group.title}>
      <h2>{group.title}</h2>
      {group.ids.map(id=>{
        const item=modules[id], active=id===current, open=expanded===id;
        return <div key={id}>
          <div className={s.item} data-current={active}>
            <Link onClick={close} href={item.href} aria-current={active?'page':undefined}><Icon name={item.icon} size={18}/>{item.title}</Link>
            {hasViews(id)&&<button type="button" aria-label={'Submenu de '+item.title} aria-controls={uid+id} aria-expanded={open}
              onClick={()=>setExpanded(open?undefined:id)}><Icon name="down" size={16}/></button>}
          </div>
          {hasViews(id)&&<div className={s.nested} hidden={!open} id={uid+id}>
            {open&&Object.entries(views[id]).map(([key,label])=>
              <Link key={key} onClick={close} href={item.href+'?view='+encodeURIComponent(key)}
                aria-current={active&&selectedView(id,query.get('view'))===key?'location':undefined}>{label}</Link>)}
          </div>}
        </div>;
      })}
    </section>)}
  </nav>;
}

function Navigation({children}:{children:ReactNode}){
  const query=useSearchParams();
  const path=usePathname();
  const auth=useAuth();
  const drawer=useRef<HTMLDialogElement>(null);
  const search=useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(false);
  const current=activeModule(path,query);
  const customer=current==='portal'||current==='billing'||current==='orders';
  // Someone of a client company only has the portal: no internal menu, search or start page.
  const clientOnly=useClientOnly()&&auth.authenticated, router=useRouter();
  useEffect(()=>{if(clientOnly&&current&&current!=='portal'&&current!=='services')router.replace(modules.portal.href);},[clientOnly,current,router]);
  const department=current==='fiscal'||current==='accounting'||current==='payroll';
  const close=()=>{drawer.current?.close();search.current?.close();};
  // Before the effects of the page, which start the first requests.
  useLayoutEffect(()=>{
    enterScreen(current);
    if(document.hidden)leaveScreen();
    const hide=()=>{if(document.hidden)leaveScreen();};
    document.addEventListener('visibilitychange',hide);
    return ()=>document.removeEventListener('visibilitychange',hide);
  },[current]);
  useEffect(()=>{
    close();
    const title=current?modules[current].title:'';
    const sub=current&&hasViews(current)?(views[current] as Record<string,string>)[selectedView(current,query.get('view'))]:'';
    document.title=[sub,title,'ORBE'].filter(Boolean).join(' · ');
  },[path,query,current]);
  useEffect(()=>{
    function keys(event:KeyboardEvent){
      if(event.defaultPrevented||event.altKey||document.querySelector('dialog[open]'))return;
      const shortcut=(event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k';
      const slash=event.key==='/'&&!event.ctrlKey&&!event.metaKey&&
        !(event.target instanceof HTMLElement && (event.target.isContentEditable||event.target.closest('input,select,textarea')));
      if((shortcut||slash)&&search.current){event.preventDefault();search.current.showModal();}
    }
    window.addEventListener('keydown',keys);
    return ()=>window.removeEventListener('keydown',keys);
  },[]);
  if(!auth.authenticated)return <>{children}</>;
  return <div className={department||clientOnly?s.full:s.layout}>
    <a className={s.skip} href="#main-area">Ir ao conteúdo</a>
    <header className={s.bar}>
      <Link className={s.logo} href={customer||clientOnly?'/portal':modules.home.href} aria-label={customer?'ORBE · Portal do cliente':'ORBE · Início'}>
        <img width="98" height="40" alt="ORBE" src="/orbe-logo.png"/>
      </Link>
      {!clientOnly&&<><button className={s.toggle} aria-expanded={open} aria-controls="modules" onClick={()=>{drawer.current?.showModal();setOpen(true);}}>
        <Icon name="menu"/>Módulos
      </button>
      <button className={s.search} aria-label="Buscar módulo ou ação" aria-haspopup="dialog" onClick={()=>search.current?.showModal()}>
        <Icon name="search"/><span>Buscar módulo ou ação</span><kbd>Ctrl K</kbd>
      </button>
      {(department||customer)&&<Link href={modules.home.href} className={s.start}><Icon name="home" size={17}/>Início</Link>}</>}
      <button className={s.exit} onClick={()=>void auth.logout()}><Icon name="exit" size={18}/>Sair</button>
    </header>
    {!department&&!clientOnly&&<aside className={s.rail}><Menu customer={customer} current={current}/></aside>}
    <dialog ref={drawer} id="modules" className={s.drawer} aria-label="Módulos" onClose={()=>setOpen(false)}
      onClick={e=>{if(e.target===drawer.current)close();}}>
      <div><div className={s.drawerHead}>Módulos{customer&&<Link className={s.back} onClick={close} href={modules.home.href}>Início</Link>}<button onClick={close} aria-label="Fechar menu"><Icon name="close"/></button></div>
        {open&&<Menu customer={customer} current={current} close={close}/>}
      </div>
    </dialog>
    {!clientOnly&&<ModuleSearch dialog={search} customer={customer}/>}
    <div className={s.content} id="main-area" tabIndex={-1}>{children}</div>
  </div>;
}

export function PageHeading({id,children}:{id:ModuleId;children?:ReactNode}){
  return <header className={s.heading}>
    <div><h1>{modules[id].title}</h1><p>{modules[id].hint}</p></div>
    {children}
  </header>;
}

// O histórico nativo integrado ao roteador mantém os campos montados na troca de aba.
export function changeQuery(fields:Record<string,string|null>){
  const url=new URL(window.location.href);
  for(const [key,value] of Object.entries(fields)){
    if(value===null)url.searchParams.delete(key);
    else url.searchParams.set(key,value);
  }
  if(url.href!==window.location.href)window.history.pushState(null,'',url);
}
export function useView<M extends WithViews>(id:M){
  const view=selectedView(id,useSearchParams().get('view'));
  return [view,(next:View<M>)=>{if(next!==view)changeQuery({view:next});}] as const;
}

type Options<T extends string>={
  name:string; labels:Record<T,string>; active:T; select:(key:T)=>void; disabled?:boolean; panels?:string;
};
export function Submenu<T extends string>({name,labels,active,select,disabled,panels}:Options<T>){
  const keys=Object.keys(labels) as T[];
  const refs=useRef<(HTMLButtonElement|null)[]>([]);
  return <nav className={s.tabs} role={panels?'tablist':undefined} aria-label={name} data-submenu="">
    {keys.map((key,i)=>{
      const selected=active===key;
      const semantics=panels?{role:'tab',id:panels+'-tab-'+i,'aria-selected':selected,'aria-controls':panels+'-panel-'+i,tabIndex:selected?0:-1}:{'aria-pressed':selected};
      return <button key={key} type="button" disabled={disabled} {...semantics} ref={el=>{refs.current[i]=el;}}
        onClick={()=>{if(!selected)select(key);}} onKeyDown={event=>{
          const next:Record<string,number>={ArrowRight:(i+1)%keys.length,ArrowLeft:(i-1+keys.length)%keys.length,Home:0,End:keys.length-1};
          const n=next[event.key];
          if(n===undefined)return;
          event.preventDefault();
          refs.current[n]?.focus();
          if(keys[n]!==active)select(keys[n]!);
        }}>{labels[key]}</button>;
    })}
  </nav>;
}
export function ModuleTabs<M extends WithViews>({id,active,select,disabled}:{
  id:M;active:View<M>;select:(key:View<M>)=>void;disabled?:boolean
}){
  return <Submenu name={modules[id].title} labels={views[id] as Record<View<M>,string>} active={active} select={select} disabled={disabled}/>;
}
export function Sections<M extends WithViews>({id,children}:{id:M;children:ReactNode[]}){
  const uid=useId();
  const [active,select]=useView(id);
  const labels=views[id] as Record<View<M>,string>;
  const index=Object.keys(labels).indexOf(active);
  return <div className={s.sections}>
    <Submenu name={modules[id].title} labels={labels} active={active} select={select} panels={uid}/>
    {children.map((child,i)=><div key={i} id={uid+'-panel-'+i} role="tabpanel" tabIndex={0} aria-labelledby={uid+'-tab-'+i} hidden={i!==index}>{child}</div>)}
  </div>;
}
