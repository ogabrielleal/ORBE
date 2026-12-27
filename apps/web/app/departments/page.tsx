'use client';

import Link from 'next/link';
import { useAuth } from '../../components/auth-provider';
import { PageHeading } from '../../components/workspace';
import { ClosingLinks, DepartmentLinks } from '../../components/department-links';
import { modules } from '../../lib/navigation';
import { Icon } from '../../components/icon';
import s from '../home.module.css';

export default function DepartmentsPage(){
  const auth=useAuth();
  if(!auth.authenticated)return <main className="engine-shell"><h1>Departamentos</h1><p>Entre para acessar os departamentos do escritório.</p><button onClick={()=>void auth.login()}>Entrar</button></main>;
  return <main className={s.home}>
    <PageHeading id="departments"/>
    <DepartmentLinks/>
    <ClosingLinks/>
    <h2>Outros acessos</h2>
    <nav className={s.shortcuts} aria-label="Outros acessos">
      {(['processes','official','portal'] as const).map(id=>{
        const item=modules[id];
        return <Link key={id} href={item.href}><Icon name={item.icon}/>
          <span>{item.title}<small>{item.hint}</small></span><Icon name="right" size={16}/>
        </Link>;
      })}
    </nav>
    <h2>Antes de calcular</h2>
    <p>Confira a empresa, a competência e a versão das regras. Cada pacote precisa de fonte normativa, vigência, revisão independente e ativação. As operações respeitam as permissões do escritório, o contrato e os controles de fechamento.</p>
  </main>;
}
