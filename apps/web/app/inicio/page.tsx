'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from '../providers';
import { changeQuery, PageHeading } from '../../components/workspace';
import { ClosingLinks, DepartmentLinks } from '../../components/department-links';
import { Icon } from '../../components/icon';
import { defaultsLink, groups, hasViews, modules, viewLink, views } from '../../lib/navigation';
import styles from '../home.module.css';

const shortcuts=[
  {title:views.admin.Carteira, href:viewLink('admin','Carteira'), icon:'office', detail:'Empresas e estabelecimentos'},
  {title:views.tasks.queue, href:modules.tasks.href, icon:'check', detail:'Prazos, revisão e entregas'},
  {title:views.tasks.documents, href:viewLink('tasks','documents'), icon:'folder', detail:'Envio e consulta de arquivos'},
  {title:views.admin.CRM, href:viewLink('admin','CRM'), icon:'briefcase', detail:'Contatos, oportunidades e propostas'},
  {title:modules.official.title, href:modules.official.href, icon:'stamp', detail:'XML, SPED, ECD e eSocial'},
  {title:'Configurações de cálculo', href:defaultsLink, icon:'settings', detail:'Parâmetros por empresa'}
] as const;

function Directory(){
  return <div className={styles.directory}>
    {groups.map(group=><section key={group.title}>
      <h2>{group.title}</h2>
      <div>{group.ids.filter(id=>id!=='home').map(id=>{
        const item=modules[id];
        return <article key={id}>
          <Link href={item.href}><Icon name={item.icon}/>{item.title}<Icon name="right" size={16}/></Link>
          {hasViews(id)?Object.entries(views[id]).map(([key,label])=>
            <Link prefetch={false} key={key} href={item.href+'?view='+encodeURIComponent(key)}>{label}</Link>):<p>{item.hint}</p>}
        </article>;
      })}</div>
    </section>)}
  </div>;
}

export default function Home(){
  const auth=useAuth();
  const expanded=useSearchParams().get('modules')==='all';
  useEffect(()=>{
    if(!expanded)return;
    const back=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&!document.querySelector('dialog[open]'))changeQuery({modules:null});
    };
    window.addEventListener('keydown',back);
    return ()=>window.removeEventListener('keydown',back);
  },[expanded]);
  const logo=<img className={styles.logo} src="/orbe-logo.png" width="128" height="53" alt="ORBE"/>;
  if(!auth.authenticated)return <main className={styles.entry}>
    <section className={styles.signIn}>
      {logo}
      <h1>Sessão encerrada</h1>
      <p>Entre novamente para acessar sua área de trabalho.</p>
      <button onClick={()=>void auth.login()}>Entrar <Icon name="arrow"/></button>
      <p><a href="/portal">Portal do cliente</a> · <a href="/servicos">Serviços e propostas</a></p>
    </section>
  </main>;
  return <main className={styles.home}>
    <PageHeading id="home">
      <button className={styles.all} aria-expanded={expanded} aria-controls="workspace"
        onClick={()=>changeQuery({modules:expanded?null:'all'})}>
        <Icon name={expanded?'close':'grid'} size={17}/>{expanded?'Voltar ao início':'Todos os módulos'}
      </button>
    </PageHeading>
    <div id="workspace">
      {expanded?<Directory/>:<>
        <h2>Departamentos</h2>
        <DepartmentLinks/>
        <h2>Acessos rápidos</h2>
        <nav className={styles.shortcuts} aria-label="Acessos rápidos">
          {shortcuts.map(({title,detail,href,icon})=>
            <Link key={href} href={href}>
              <Icon name={icon} size={21}/>
              <span>{title}<small>{detail}</small></span><Icon name="right" size={16}/>
            </Link>)}
        </nav>
        <ClosingLinks/>
      </>}
    </div>
  </main>;
}
