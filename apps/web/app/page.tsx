'use client';
import Link from 'next/link';
import styles from './home.module.css';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from './providers';
import { actions } from '../lib/department-actions';
const navigation = [
  ['/admin/foundation','Fundação e Administração'],
  ['/portal','Portal do cliente'],
  ['/servicos','Serviços e propostas'],
  ['/operations','Portal de produção'],
  ['/departments','Departamentos'],
  ['/departments/operations','Operações departamentais'],
  ['/departments/official','Integrações oficiais'],
  ['/management','Atendimento e gestão'],
  ['/technology','Tecnologia e inteligência'],
  ['/expansion','Expansão de serviços'],
  ['/billing','Faturamento'],
  ['/saas','Gestão SaaS · Admin']
] as const;

const items = [
{slug:'platform',href:'/admin/foundation?view=Parceiros',title:'Plataforma e parceiros',group:'Fundação',desc:'Tenants, configurações e suporte.'},
{slug:'identity',href:'/admin/foundation?view=Usuários',title:'Identidade e permissões',group:'Fundação',desc:'Usuários, papéis e acessos.'},
{slug:'crm',href:'/admin/foundation?view=CRM',title:'CRM comercial B2B',group:'Comercial',desc:'Leads, oportunidades e atividades.'},
{slug:'contracts',href:'/admin/foundation?view=Contratos',title:'Contratos e precificação',group:'Comercial',desc:'Serviços, contratos, preços e SLA.'},
{slug:'onboarding',href:'/admin/foundation?view=Onboarding',title:'Onboarding e migração',group:'Comercial',desc:'Implantação, carteira e go-live.'},
{slug:'portfolio',href:'/admin/foundation?view=Carteira',title:'Carteira e CNPJs',group:'Fundação',desc:'Clientes finais e estabelecimentos.'},
{slug:'portal',href:'/portal',title:'Portal do cliente',group:'Operações',desc:'Entrada de demandas e aprovações.'},
{slug:'documents',href:'/operations',title:'GED documental',group:'Operações',desc:'Documentos, versões e retenção.'},
{slug:'workflow',href:'/operations',title:'Workflow e PCP',group:'Operações',desc:'Tarefas, prazos, dependências e SLA.'},
{slug:'fiscal',href:'/departments/operations?module=fiscal',title:'Departamento Fiscal',group:'Produção',desc:'Motor determinístico de apuração, escrituração e obrigações.'},
{slug:'accounting',href:'/departments/operations?module=accounting',title:'Departamento Contábil',group:'Produção',desc:'Partidas dobradas, conciliação, ativo e fechamento.'},
{slug:'payroll',href:'/departments/operations?module=payroll',title:'Departamento Pessoal',group:'Produção',desc:'Folha, rubricas, férias, 13º e rescisões parametrizadas.'},
{slug:'corporate',href:'/departments/operations?view=corporateValidate',title:'Societário e legalização',group:'Produção',desc:'Processos, checklists determinísticos e protocolos.'},
{slug:'support',href:'/management?view=support',title:'Partner Success',group:'Gestão',desc:'Chamados, comunicação e satisfação.'},
{slug:'quality',href:'/management?view=quality',title:'Qualidade e compliance',group:'Gestão',desc:'Revisões, riscos e ações corretivas.'},
{slug:'finance',href:'/management?view=finance',title:'Financeiro ORBE',group:'Gestão',desc:'Faturamento, contas e rentabilidade.'},
{slug:'hr',href:'/management?view=hr',title:'RH interno',group:'Gestão',desc:'Pessoas, vagas e treinamentos.'},
{slug:'itsm',href:'/management?view=itsm',title:'TI e ativos',group:'Tecnologia',desc:'Incidentes, ativos e mudanças.'},
{slug:'integrations',href:'/technology?view=integrations',title:'Hub de integrações',group:'Tecnologia',desc:'Conectores, APIs e execuções.'},
{slug:'bi',href:'/technology?view=bi',title:'BI e indicadores',group:'Inteligência',desc:'Dashboards e relatórios.'},
{slug:'knowledge',href:'/technology?view=knowledge',title:'Base de conhecimento',group:'Operações',desc:'POPs, manuais e treinamentos.'},
{slug:'notifications',href:'/technology?view=notifications',title:'Notificações',group:'Operações',desc:'Alertas e comunicação.'},
{slug:'bpo-finance',href:'/expansion?view=bpo',title:'BPO Financeiro',group:'Expansão',desc:'Pagamentos, recebimentos e caixa.'},
{slug:'special-services',href:'/expansion?view=projects',title:'Serviços especializados',group:'Expansão',desc:'IRPF, consultoria e projetos.'}];
const paths = {
  note:'M6 3h8l5 5v13H5V3h1m8 0v6h5M9 13h6M9 17h4',
  book:'M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1Zm0 0v14',
  people:'M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m11-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-3.6a4 4 0 0 1 0 7.2m1 3.5a4 4 0 0 1 4 4V20',
  folder:'M2 7a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10H2V7Zm0 4h20',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  office:'M4 21V3h11v18M15 10h5v11M2 21h20M8 7h3m-3 4h3m-3 4h3',
  arrow:'M4 12h16m-6-6 6 6-6 6',
  open:'M5 19 19 5M6 5h13v13',
  search:'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 16l5 5',
  close:'M6 6l12 12M18 6 6 18',
  exit:'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  check:'m4 6 2 2 4-4m3 3h7M4 16l2 2 4-4m3 3h7',
  settings:'M4 7h4m5 0h7M4 17h7m5 0h4M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm3 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z'
};
function Icon({name,size=19}:{name:keyof typeof paths;size?:number}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
const mainAreas=[
  {slug:'fiscal',name:'Fiscal',icon:'note',detail:'Notas fiscais, impostos e obrigações'},
  {slug:'accounting',name:'Contábil',icon:'book',detail:'Lançamentos, conciliação e balanço'},
  {slug:'payroll',name:'Pessoal',icon:'people',detail:'Folha, férias, 13º e rescisões'}
] as const;
const shortcuts=[
  ['office','Carteira de clientes','/admin/foundation?view=Carteira'],
  ['check','Tarefas e documentos','/operations'],
  ['folder','Portal do cliente','/portal'],
  ['settings','Configurações de cálculo','/departments/operations?defaults=open']
] as const;
const areaDetails:Record<string,string>={
  '/servicos':'Conhecer os departamentos e solicitar uma proposta',
  '/admin/foundation':'Cadastrar parceiros, empresas e usuários',
  '/departments':'Abrir os painéis e acessar o Societário',
  '/departments/operations':'Consultar, calcular e revisar operações',
  '/departments/official':'Importar XML, validar SPED e preparar o eSocial',
  '/management':'Abrir chamados e registrar ocorrências',
  '/technology':'Configurar integrações, relatórios e alertas',
  '/expansion':'Lançar pagamentos, recebimentos e projetos',
  '/billing':'Consultar faturas e gerenciar pagamentos',
  '/saas':'Criar planos e administrar assinaturas'
};
const catalog=[
  ...items,
  ...navigation.filter(([href])=>!items.some(item=>item.href===href)).map(([href,title])=>({slug:href,href,title,desc:areaDetails[href]??'',group:'Áreas do sistema'})),
  {slug:'defaults',href:shortcuts[3][2],title:shortcuts[3][1],group:'Produção',desc:'Pró-labore, contas e parâmetros por empresa.'}
];
const operations=Object.entries(actions).map(([key,action])=>({
  slug:key,href:'/departments/operations?view='+key,title:action.label,group:'Operações',desc:''
}));
function normalize(value:string){return value.replaceAll('-', ' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');}

export default function Home(){
  const auth=useAuth();
  const [search,setSearch]=useState('');
  const [expanded,setExpanded]=useState(false);
  const query=normalize(search.trim());
  const searchBox=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    if(!auth.authenticated)return;
    function keys(e:KeyboardEvent){
      if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&document.activeElement!==searchBox.current){
        e.preventDefault();searchBox.current?.focus();
      }
      if(e.key==='Escape'){setSearch('');setExpanded(false);searchBox.current?.blur();}
    }
    window.addEventListener('keydown',keys);
    return ()=>window.removeEventListener('keydown',keys);
  },[auth.authenticated]);
  const logo=<img className={styles.logo} src="/orbe-logo.png" width="128" height="53" alt="ORBE"/>;
  if(!auth.authenticated)return <main className={styles.entry}>
    <section className={styles.signIn}>
      {logo}
      <h1>Sessão encerrada</h1>
      <p>Entre novamente para acessar sua área de trabalho.</p>
      <button onClick={()=>void auth.login()}>Entrar <Icon name="arrow"/></button>
      <p><a href="/portal">Área do cliente</a> · <a href="/servicos">Serviços e propostas</a></p>
    </section>
  </main>;
  const results=catalog.filter(item=>normalize([item.title,item.desc,item.group,item.slug].join(' ')).includes(query));
  if(query)results.push(...operations.filter(item=>normalize(item.title).includes(query)&&!results.some(x=>x.href===item.href)));
  const showCatalog=expanded||Boolean(query);
  return <main className={styles.home}>
    <header className={styles.bar}><div className={styles.barInner}>
      <Link aria-label="Início" href="/" onClick={()=>{setSearch('');setExpanded(false);}}>{logo}</Link>
      <div className={styles.controls}>
        <button aria-expanded={showCatalog} aria-controls="workspace" onClick={()=>{setSearch('');setExpanded(!showCatalog);}}>
          <Icon name={showCatalog?'close':'grid'}/>{showCatalog?'Voltar ao início':'Todos os módulos'}
        </button>
        <button onClick={()=>void auth.logout()}><Icon name="exit"/>Sair</button>
      </div>
    </div></header>
    <section id="workspace" className={styles.workspace}>
      <div className={styles.heading}>
        <h1>{query?'Resultados da busca':expanded?'Todos os módulos':'Área de trabalho'}</h1>
        <div className={styles.search} role="search">
          <Icon name="search" size={21}/>
          <input ref={searchBox} aria-label="Pesquisar módulo" value={search} onChange={e=>setSearch(e.target.value)}
            placeholder="Buscar módulo ou serviço" onKeyDown={e=>{if(e.key==='Enter'&&query&&results.length===1)document.getElementById('module-match')?.click();}}/>
          {search?<button aria-label="Limpar busca" onClick={()=>{setSearch('');searchBox.current?.focus();}}><Icon name="close"/></button>:<kbd>/</kbd>}
        </div>
      </div>
      {showCatalog?<div className={styles.directory}>
        {!results.length&&<p role="status">Nenhum módulo encontrado. Tente outro termo.</p>}
        {Array.from(new Set(results.map(x=>x.group))).map(group=><section key={group}>
          <h2>{group}</h2>
          <div className={styles.list}>{results.filter(item=>item.group===group).map(item=>
            <Link key={item.slug} id={results.length===1?'module-match':undefined} href={item.href}><span>{item.title}{item.group==='Áreas do sistema'&&<small>{item.desc}</small>}</span><Icon name="arrow" size={17}/></Link>
          )}</div>
        </section>)}
      </div>:<>
        <nav className={styles.areas} aria-label="Departamentos principais">
          {mainAreas.map(({slug,name,icon,detail})=>
            <Link key={slug} href={items.find(item=>item.slug===slug)!.href}>
              <div className={styles.upper}><span><Icon name={icon} size={25}/></span><Icon name="open" size={18}/></div>
              <h2>{name}</h2><p>{detail}</p>
            </Link>
          )}
        </nav>
        <h2 className={styles.quickHeading}>Acessos rápidos</h2>
        <nav aria-label="Acessos rápidos" className={styles.shortcuts}>
          {shortcuts.map(([icon,label,href])=><Link key={href} href={href}><Icon name={icon}/>{label}</Link>)}
        </nav>
      </>}
    </section>
  </main>;
}
