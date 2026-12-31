'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../components/auth-provider';
import { useCities } from '../../components/picker';
import { ProductionWorkspace } from '../../components/production-workspace';
import { PageHeading, Sections, useView } from '../../components/workspace';
import { DocumentsView, InvoicesView } from '../../components/portal/documents';
import { RequestForm } from '../../components/portal/request';
import { AccessView, CalendarView, HomeView, PeopleView, RequestsView } from '../../components/portal/views';
import { Loading, PortalProvider, Text, useAction, useLoad, useSend, type Task } from '../../components/portal/ui';
import { apiRequest } from '../../lib/api';
import { regimeNames } from '../../lib/choices';
import { taxId, type Company } from '../../lib/portal';
import entry from '../servicos/public.module.css';
import s from '../../components/portal/portal.module.css';

export default function PortalPage() {
  const auth = useAuth();
  if (!auth.authenticated) return <main className={entry.entry}><section>
    <a href="/servicos"><img alt="ORBE" width="108" height="45" src="/orbe-logo.png"/></a>
    <h1>Portal do cliente</h1>
    <p>Peça admissões e férias, veja guias, notas e prazos da sua empresa e fale com o escritório.</p>
    <button className={entry.primary} onClick={() => void auth.login()}>Entrar no portal <span aria-hidden="true">→</span></button>
    <details><summary>Precisa de ajuda para entrar?</summary><p>Use o e-mail que o escritório ou o responsável da empresa cadastrou. Na primeira vez, tenha em mãos o código do convite.</p></details>
    <a href="/servicos">Conhecer os serviços do ORBE ↗</a>
  </section></main>;
  return <main className="production-shell"><PageHeading id="portal"/><div className={s.portal}>
    <ProductionWorkspace quiet empty={<Invitation/>}>{tenant => <Portal key={tenant} tenant={tenant}/>}</ProductionWorkspace>
  </div></main>;
}
/** First access: the code proves the invitation and the e-mail of the sign-in must be the invited one. */
function Invitation() {
  const auth = useAuth(), {busy, run, feedback} = useAction(), [code, setCode] = useState('');
  return <section className={s.panel} style={{maxWidth: 560}}><h2>Primeiro acesso</h2><p className={s.muted}>Informe o código do convite que você recebeu do escritório ou do responsável da empresa.</p>
    <form onSubmit={e => { e.preventDefault(); void run(async () => {
      const [tenantId, token, ...rest] = code.trim().split('.');
      if (!tenantId || !token || rest.length) throw new Error('Código incompleto. Copie o convite inteiro.');
      await apiRequest('/identity/invitations/accept', await auth.getAccessToken(), {method: 'POST', body: {tenantId, token}});
      window.location.reload();
    }); }}><Text label="Código do convite" required max={400} value={code} change={setCode}/><div className={s.actions}><button className={s.primary} disabled={busy || !code.trim()}>Liberar acesso</button></div></form>{feedback}</section>;
}
const remembered = 'orbe.portalCompany';
function Portal({tenant}: {tenant: string}) {
  const send = useSend(tenant, '/tenants/current/client-portal'), context = useLoad<{client: boolean; manage: boolean; companies: Company[]}>(send, ''), [id, setId] = useState(() => localStorage.getItem(remembered) ?? ''), list = context.data?.companies ?? [], company = list.find(c => c.id === id) ?? list[0], cities = useCities();
  return <Loading of="as empresas" {...context}>{!company ? <section className={s.panel}><p>Nenhuma empresa vinculada ao seu acesso. Fale com o escritório.</p></section> : <>
    <div className={s.company}><div><b>{company.name}</b><small>{[taxId(company.cnpj), cities.find(c => c.value === company.city)?.text ?? company.state, regimeNames[company.regime as keyof typeof regimeNames]].filter(Boolean).join(' · ')}</small></div>
      {list.length > 1 && <label><small>Empresa</small><select value={company.id} onChange={e => { localStorage.setItem(remembered, e.target.value); setId(e.target.value); }}>{list.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}</div>
    <CompanyPortal key={company.id} company={company} send={send} client={context.data!.client} manage={context.data!.manage}/></>}</Loading>;
}
function CompanyPortal({company, send, client, manage}: {company: Company; send: ReturnType<typeof useSend>; client: boolean; manage: boolean}) {
  const [view, select] = useView('portal'), [task, start] = useState<Task | null>(null), [version, bump] = useState(0), [file, setFile] = useState(''), changed = useCallback(() => bump(n => n + 1), []);
  const go = useCallback((next: string) => select(next as typeof view), [select]), value = useMemo(() => ({company, client, manage, send, version, changed, start, go}), [company, client, manage, send, version, changed, go]);
  // Only the views already opened stay loaded, so the start page asks just for what it shows.
  const [seen, note] = useState(() => new Set([view])), on = (key: typeof view) => seen.has(key) || key === view;
  useEffect(() => { note(current => current.has(view) ? current : new Set([...current, view])); }, [view]);
  return <PortalProvider value={value}>{task && <RequestForm key={task.id ?? task.kind + (task.employeeId ?? '')} task={task}/>}
    <div hidden={!!task}><Sections id="portal">
      {[on('home') && <HomeView key="home" openFile={id => { setFile(id); go('documents'); }}/>, on('people') && <PeopleView key="people"/>, on('documents') && <DocumentsView key="documents" chosen={file} choose={setFile}/>, on('invoices') && <InvoicesView key="invoices"/>,
        on('calendar') && <CalendarView key="calendar"/>, on('requests') && <RequestsView key="requests"/>, on('access') && <AccessView key="access"/>]}
    </Sections></div></PortalProvider>;
}
