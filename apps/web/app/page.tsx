'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useAuth } from './providers';
const navigation = [
  ['/admin/foundation','Fundação e Administração'],
  ['/portal','Portal do parceiro'],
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

function Menu() {
  return <nav aria-label="Módulos">{navigation.map(([href, label]) =>
    <Link className="nav-item" key={href} href={href}>{label}</Link>
  )}</nav>;
}

const items = [
{slug:'platform',href:'/admin/foundation?view=Parceiros',title:'Plataforma e parceiros',group:'Fundação',desc:'Tenants, configurações e suporte.'},
{slug:'identity',href:'/admin/foundation?view=Usuários',title:'Identidade e permissões',group:'Fundação',desc:'Usuários, papéis e acessos.'},
{slug:'crm',href:'/admin/foundation?view=CRM',title:'CRM comercial B2B',group:'Comercial',desc:'Leads, oportunidades e atividades.'},
{slug:'contracts',href:'/admin/foundation?view=Contratos',title:'Contratos e precificação',group:'Comercial',desc:'Serviços, contratos, preços e SLA.'},
{slug:'onboarding',href:'/admin/foundation?view=Onboarding',title:'Onboarding e migração',group:'Comercial',desc:'Implantação, carteira e go-live.'},
{slug:'portfolio',href:'/admin/foundation?view=Carteira',title:'Carteira e CNPJs',group:'Fundação',desc:'Clientes finais e estabelecimentos.'},
{slug:'portal',href:'/portal',title:'Portal do parceiro',group:'Operações',desc:'Entrada de demandas e aprovações.'},
{slug:'documents',href:'/operations',title:'GED documental',group:'Operações',desc:'Documentos, versões e retenção.'},
{slug:'workflow',href:'/operations',title:'Workflow e PCP',group:'Operações',desc:'Tarefas, prazos, dependências e SLA.'},
{slug:'fiscal',href:'/departments/operations?view=fiscalBatch',title:'Departamento Fiscal',group:'Produção',desc:'Motor determinístico de apuração, escrituração e obrigações.'},
{slug:'accounting',href:'/departments/operations?view=accountingJournal',title:'Departamento Contábil',group:'Produção',desc:'Partidas dobradas, conciliação, ativo e fechamento.'},
{slug:'payroll',href:'/departments/operations?view=payrollCalculate',title:'Departamento Pessoal',group:'Produção',desc:'Folha, rubricas, férias, 13º e rescisões parametrizadas.'},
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
export default function Home(){ const [q,setQ]=useState(''); const [group,setGroup]=useState('Todos'); const auth=useAuth(); const filtered=useMemo(()=>items.filter(x=>(group==='Todos'||x.group===group)&&(`${x.title} ${x.desc}`.toLowerCase().includes(q.toLowerCase()))),[q,group]); return <main className="shell"><aside className="sidebar"><div className="brand">ORBE<span>ERP</span></div><div className="side-label">WORKSPACE</div><Menu/><div className="side-bottom">BUSINESS OPERATIONS</div></aside><section className="content"><header className="topbar"><div><div className="eyebrow">PLATAFORMA DE OPERAÇÕES</div><h1>Visão geral</h1></div><button className="user-chip" onClick={()=>auth.authenticated?void auth.logout():void auth.login()}>{auth.status === 'authenticated' ? 'Sair' : auth.status === 'initializing' ? 'Conectando...' : 'Entrar'}</button></header><details className="mobile-menu"><summary>Acessar módulos</summary><Menu/></details><section className="hero"><div><div className="eyebrow light">ORBE BUSINESS OPERATIONS</div><h2>Controle integrado.<br/>Operação inteligente.</h2><p>Centralize parceiros, equipes, processos e entregas em um só lugar.</p></div><div className="hero-mark">O</div></section><section className="stats"><div className="stat"><span>MÓDULOS</span><strong>{items.length}</strong><small>Catálogo funcional</small></div><div className="stat"><span>DEPARTAMENTOS</span><strong>04</strong><small>Fiscal · Contábil · DP · Societário</small></div><div className="stat"><span>ARQUITETURA</span><strong>HYBRID</strong><small>SaaS + dedicado</small></div></section><section className="module-head"><div><div className="eyebrow">CENTRAL DE APLICAÇÕES</div><h2>Módulos do ORBE ERP</h2></div><input aria-label="Pesquisar módulo" placeholder="Buscar módulo..." value={q} onChange={e=>setQ(e.target.value)}/></section><div className="filters">{['Todos','Fundação','Comercial','Operações','Produção','Gestão','Tecnologia','Inteligência','Expansão'].map(x=><button className={group===x?'active':''} key={x} onClick={()=>setGroup(x)}>{x}</button>)}</div><div className="module-grid">{filtered.map(m=>{const card=<><div className="module-icon">{String(items.indexOf(m)+1).padStart(2,'0')}</div><div className="module-group">{m.group}</div><h3>{m.title}</h3><p>{m.desc}</p><span className="module-open">Acessar módulo ↗</span></>;return <Link className="module-card module-card-link" href={m.href} key={m.slug}>{card}</Link>;})}{!filtered.length && <p role="status">Nenhum módulo encontrado.</p>}</div><footer>ORBE ERP · 0.20.0 · Produção contábil e gestão SaaS</footer></section></main> }
