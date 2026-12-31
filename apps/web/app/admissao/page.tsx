'use client';

import { useEffect, useRef, useState } from 'react';
import { completePerson, DependentFields, incompleteDependents, PersonFields, type Person } from '../../components/portal/person-fields';
import { useAction } from '../../components/portal/ui';
import { publicRequest } from '../../lib/api';
import { moment } from '../../lib/portal';
import s from '../../components/portal/portal.module.css';

/** Page of the candidate: no sign-in, one answer for each link. The code stays after the # and never goes in an address sent to the server. */
export default function CandidatePage() {
  const [token, setToken] = useState(''), [company, setCompany] = useState<{company: string; expiresAt: string} | null>(null), [problem, setProblem] = useState(''), [person, setPerson] = useState<Person>({nationality: '105', birthCountry: '105', dependents: []}), [sent, setSent] = useState(false), {busy, run, feedback} = useAction();
  const read = useRef('');
  useEffect(() => {
    const code = read.current ||= window.location.hash.slice(1); let active = true;
    window.history.replaceState(null, '', window.location.pathname);
    if (!code) { setProblem('Abra o link completo que você recebeu da empresa.'); return; }
    setToken(code);
    publicRequest<{company: string; expiresAt: string}>('/public/admission/open', {token: code}).then(value => { if (active) setCompany(value); }, error => { if (active) setProblem(error instanceof Error ? error.message : 'Não foi possível abrir o link.'); });
    return () => { active = false; };
  }, []);
  const missing = incompleteDependents(person), ready = String(person.name ?? '').trim().length > 4 && String(person.cpf ?? '').replace(/\D/g, '').length === 11 && person.birthDate && !missing;
  return <main className={s.portal} style={{maxWidth: 900, margin: '0 auto', padding: '26px 18px 60px'}}><img src="/orbe-logo.png" alt="ORBE" width="108" height="45"/>
    {problem ? <section className={s.panel}><h1 style={{fontSize: 24}}>Link indisponível</h1><p>{problem}</p><p className={s.muted}>Peça um novo link à empresa.</p></section>
      : sent ? <section className={s.panel}><h1 style={{fontSize: 24}}>Dados enviados</h1><p>{company?.company} já recebeu suas informações. Você pode fechar esta página.</p></section>
      : !company ? <p role="status">Abrindo o seu link…</p>
      : <form onSubmit={e => { e.preventDefault(); void run(async () => { await publicRequest('/public/admission/submit', {token, data: completePerson(person)}); setSent(true); }); }}>
        <section className={s.panel}><h1 style={{margin: '0 0 6px', fontSize: 25}}>Seus dados para a admissão</h1><p><b>{company.company}</b> pediu estas informações para o registro do seu trabalho.</p>
          <p className={s.muted}>Só a empresa e o escritório de contabilidade dela recebem os dados. Raça ou cor e deficiência são respostas suas, por autodeclaração. O link vale até {moment(company.expiresAt)}.</p></section>
        <section className={s.panel}><PersonFields value={person} change={setPerson} disabled={busy}/></section>
        <section className={s.panel}><h2>Dependentes</h2><DependentFields value={person} change={setPerson} disabled={busy}/></section>
        {missing > 0 && <p className={s.muted}>Complete ou retire os dependentes sem nome, parentesco ou nascimento.</p>}{feedback}
        <p className={s.muted}>Confira antes de enviar: o link aceita uma única resposta.</p><div className={s.actions}><button className={s.primary} disabled={busy || !ready}>{busy ? 'Enviando…' : 'Enviar meus dados'}</button></div>
      </form>}
  </main>;
}
