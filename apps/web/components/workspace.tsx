'use client';

import {Suspense,useId, useRef, useState, type ReactNode} from 'react';
import Link from 'next/link';
import {usePathname,useSearchParams} from 'next/navigation';
import {useAuth} from './auth-provider';
import s from './workspace.module.css';

const groups=[
  ['Trabalho',[['/','Início'],['/departments','Departamentos'],['/departments/operations?module=payroll','Pessoal'],['/departments/operations?module=accounting','Contábil'],['/departments/operations?module=fiscal','Fiscal'],['/departments/operations?view=corporateValidate','Societário'],['/departments/operations','Todos os processos'],['/departments/official','Integrações oficiais']]],
  ['Atendimento',[['/operations','Produção e GED'],['/portal','Portal do cliente'],['/management','Gestão e suporte'],['/expansion','Serviços adicionais']]],
  ['Escritório',[['/admin/foundation','Administração'],['/admin/foundation?view=CRM','Comercial'],['/technology','Tecnologia'],['/billing','Faturamento'],['/saas','Gestão SaaS'],['/servicos','Página de serviços']]]
] as const;
const clientGroups=[['Área do cliente',[['/portal','Solicitações'],['/billing','Assinatura e faturas'],['/servicos','Conhecer serviços']]]] as const;

export function Workspace({children}:{children:ReactNode}){
  return <Suspense fallback={null}><Navigation>{children}</Navigation></Suspense>;
}
function Navigation({children}:{children:ReactNode}){
  const query=useSearchParams();
  const auth=useAuth();
  const path=usePathname();
  const [open,setOpen]=useState(false);
  if(!auth.authenticated||path==='/')return <>{children}</>;
  const customer=path==='/portal'||path==='/billing';
  const internalDepartment=path==='/departments/operations'&&['fiscal','payroll','accounting'].includes(query.get('module')??'');
  const current=internalDepartment?path+'?module='+query.get('module'):
    path==='/admin/foundation'&&query.get('view')==='CRM'?path+'?view=CRM':
    path==='/departments/operations'&&query.get('view')?.startsWith('corporate')?path+'?view=corporateValidate':path;
  const close=()=>setOpen(false);
  return <div className={internalDepartment?s.full:s.layout} onKeyDown={e=>{if(e.key==='Escape')close();}}>
    <a className={s.skip} href="#main-area">Ir ao conteúdo</a>
    <header className={s.bar}>
      <Link href={customer?'/portal':'/'} onClick={close}><img width="90" height="37" alt="ORBE" src="/orbe-logo.png"/></Link>
      <button className={s.toggle} aria-controls="modules" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Fechar menu':'☰  Módulos'}</button>
      <div>{customer?<Link href="/">Área de trabalho</Link>:<Link href="/">Voltar ao início</Link>}
        {internalDepartment&&<button onClick={()=>void auth.logout()}>Sair</button>}</div>
    </header>
    <aside className={s.rail} id="modules" data-open={open}>
      <nav aria-label="Módulos do sistema">
        {(customer?clientGroups:groups).map(([group,links])=><section key={group}><h2>{group}</h2>{links.map(([href,label])=>
          <Link onClick={close} key={href} href={href} aria-current={href===current?'page':undefined}>{label}</Link>)}</section>)}
      </nav>
    </aside>
    <div className={s.content} id="main-area" tabIndex={-1}>{children}</div>
  </div>;
}

// Keep mounted panels so switching a tab does not discard an edited field.
export function Sections({name,names,children,active,onChange}:{name:string;names:string[];children:ReactNode[];active?:number;onChange?:(n:number)=>void}){
  const id=useId();
  const [local,setLocal]=useState(0);
  const refs=useRef<(HTMLButtonElement|null)[]>([]);
  const index=active??local;
  const select=(i:number)=>{setLocal(i);onChange?.(i);};
  return <div className={s.sections}>
    <div className={s.tabs} role="tablist" aria-label={name}>
      {names.map((text,i)=><button key={text} type="button" role="tab" id={id+'-tab-'+i} aria-selected={index===i}
        ref={el=>{refs.current[i]=el;}} aria-controls={id+'-panel-'+i} tabIndex={index===i?0:-1}
        onClick={()=>select(i)} onKeyDown={event=>{
          const next:Record<string,number>={ArrowRight:(i+1)%names.length,ArrowLeft:(i-1+names.length)%names.length,Home:0,End:names.length-1};
          const n=next[event.key];
          if(n!==undefined){event.preventDefault();select(n);refs.current[n]?.focus();}
        }}>{text}</button>)}
    </div>
    {children.map((child,i)=><div key={i} id={id+'-panel-'+i} role="tabpanel" tabIndex={0} aria-labelledby={id+'-tab-'+i} hidden={i!==index}>{child}</div>)}
  </div>;
}
