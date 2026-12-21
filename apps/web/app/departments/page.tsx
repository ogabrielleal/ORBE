'use client';
import Link from 'next/link';
import { useAuth } from '../../components/auth-provider';

const departments = [
  { code:'FISCAL', view:'fiscalBatch', title:'Fiscal', description:'Documentos fiscais, escrituração, apuração, obrigações, guias e fechamento.', controls:['Lotes documentais e duplicidades','Pacotes legais versionados','Apuração, revisão e aprovação'] },
  { code:'ACCOUNTING', view:'accountingJournal', title:'Contábil', description:'Plano de contas, lançamentos, conciliações, imobilizado e demonstrações.', controls:['Partidas dobradas e estornos','Integrações Fiscal e DP','Fechamento por competência'] },
  { code:'PAYROLL', view:'payrollCalculate', title:'Departamento Pessoal', description:'Empregadores, colaboradores, folha, férias, 13º, rescisões e instrumentos coletivos.', controls:['Rubricas e incidências configuráveis','CCT/ACT, reajustes e progressões','Apontamentos e aprovações'] },
  { code:'CORPORATE', view:'corporateValidate', title:'Societário', description:'Abertura, alteração, legalização, documentos e acompanhamento de protocolos.', controls:['Checklists obrigatórios','Revisão documental','Histórico de exigências e protocolos'] }
];

export default function DepartmentsPage(){
  const auth=useAuth();
  if(!auth.authenticated)return <main className="engine-shell"><h1>Departamentos produtivos</h1><p>Entre para acessar os departamentos do escritório.</p><button onClick={()=>void auth.login()}>Entrar</button></main>;
  return <main className="engine-shell">
    <header className="engine-header"><div><div className="engine-eyebrow">ORBE ERP · PRODUÇÃO CONTÁBIL</div><h1>Departamentos produtivos</h1><p>Operações guiadas por formulários, motores determinísticos, revisão independente e evidências.</p></div><button onClick={()=>void auth.logout()}>Sair</button></header>
    <div className="engine-actions"><Link href="/departments/operations" className="engine-primary-link">Abrir central de operações</Link><Link href="/departments/official" className="engine-link">XML, SPED e eSocial</Link><Link href="/portal" className="engine-link">Portal do parceiro</Link></div>
    <section className="engine-department-grid">{departments.map(department=><article className="engine-card" key={department.code}><div className="engine-eyebrow">{department.code}</div><h2>{department.title}</h2><p>{department.description}</p><ul>{department.controls.map(item=><li key={item}>{item}</li>)}</ul><Link href={`/departments/operations?${department.code==='CORPORATE'?'view='+department.view:'module='+department.code.toLowerCase()}`} className="engine-link">{department.code==='CORPORATE'?'Abrir operações':'Abrir painel'} →</Link></article>)}</section>
    <section className="engine-card"><h2>Governança dos motores</h2><p>Os pacotes de regras precisam ser cadastrados com fonte normativa, vigência, versão, revisão independente e ativação controlada. Cálculos financeiros e tributários usam centavos inteiros e não assumem alíquotas legais padrão.</p><p>As operações executadas ficam sujeitas às permissões do escritório, ao escopo contratado e aos controles de fechamento.</p></section>
    <footer>ORBE ERP · Departamentos produtivos · Revisão e homologação obrigatórias.</footer>
  </main>;
}
