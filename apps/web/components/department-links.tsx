import Link from 'next/link';
import { areas, modules } from '../lib/navigation';
import { Icon } from './icon';
import s from '../app/home.module.css';

export function DepartmentLinks(){
  return <nav aria-label="Departamentos principais" className={s.areas}>
    {areas.map(id=>{
      const item=modules[id];
      return <Link key={id} href={item.href} data-area={id}>
        <div><span><Icon name={item.icon} size={24}/></span><Icon name="open" size={17}/></div>
        <strong>{item.title}</strong><p>{item.hint}</p>
      </Link>;
    })}
  </nav>;
}

export function ClosingLinks(){
  return <section className={s.closing}>
    <div><h2>Fechamento do mês</h2><p>Revise o Fiscal e a folha antes de fechar o Contábil.</p></div>
    <nav aria-label="Revisão e fechamento">
      {(['fiscal','payroll','accounting'] as const).map(id=>
        <Link key={id} href={modules[id].href+'&routine=close'}>{modules[id].title}<Icon name="arrow" size={16}/></Link>)}
    </nav>
  </section>;
}
