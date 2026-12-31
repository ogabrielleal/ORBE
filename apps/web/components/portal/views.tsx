'use client';

import { useState } from 'react';
import { calendarKinds, choices, day, kindHints, kindLabel, kindNames, longMonth, monthGrid, needNames, period, profileNames, reais, sectorNames, shiftMonth, statusNames, weekdays, type Employee, type Kind, type Mark, type PortalFile, type RequestRow, type Sector } from '../../lib/portal';
import { thisMonth, today } from '../../lib/dates';
import { Icon, type IconName } from '../icon';
import { RecordTable } from '../record-list';
import { RequestDialog } from './request';
import { CopyBox, Loading, Select, Text, Toggle, useAction, useLoad, usePortal } from './ui';
import s from './portal.module.css';

type News = {id: string; title: string; body: string; url: string | null; sector: Sector; startsOn: string};
type Home = {requests: {drafts: number; running: number; information: number}; waiting: PortalFile[]; waitingTotal: number; recent: PortalFile[]; next: Mark[]; news: News[]};
type Notice = {id: string; title: string; body: string; readAt?: string | null; status?: string; createdAt: string};
const kindIcons: Record<Kind, IconName> = {ADMISSION: 'people', VACATION: 'calendar', TERMINATION: 'close', ENTRIES: 'list', TIMESHEET: 'clock', ABSENCE: 'note', CHANGE: 'settings', GENERAL: 'bell'};
const payrollKinds: Kind[] = ['ADMISSION', 'VACATION', 'TERMINATION', 'ENTRIES', 'TIMESHEET', 'ABSENCE', 'CHANGE'];

export function QuickActions({kinds}: {kinds: Kind[]}) {
  const {company, start} = usePortal(), allowed = kinds.filter(k => k === 'GENERAL' || company.sectors.includes('PAYROLL'));
  return <><ul className={s.quick}>{allowed.map(kind => <li key={kind}><button type="button" disabled={!company.canWrite} onClick={() => start({kind})}><Icon name={kindIcons[kind]} size={21}/>{kindNames[kind]}<small>{kindHints[kind]}</small></button></li>)}</ul>
    {!company.canWrite && <p className={s.muted} style={{marginTop: 10}}>O seu acesso é só de consulta.</p>}</>;
}
export function HomeView({openFile}: {openFile: (id: string) => void}) {
  const {company, client, send, version, go} = usePortal(), home = useLoad<Home>(send, `/companies/${company.id}/home`, version), notices = useLoad<Notice[]>(send, '/notifications', version), {run, feedback} = useAction(), h = home.data;
  const unread = notices.data?.filter(n => !n.readAt && n.status !== 'read') ?? [];
  const file = (f: PortalFile, detail: string) => <li key={f.id}><div><b>{f.title}</b><small>{detail}</small></div><button type="button" className={s.secondary} onClick={() => openFile(f.id)}>Abrir</button></li>;
  return <Loading of="o início" {...home}>{h && <>
    <section className={s.panel} aria-labelledby="home-start"><h2 id="home-start">O que você precisa?</h2><p className={s.muted}>Escolha e siga as perguntas. O escritório recebe na hora.</p><QuickActions kinds={['ADMISSION', 'VACATION', 'ENTRIES', 'TIMESHEET', 'TERMINATION', 'GENERAL']}/></section>
    <div className={s.columns}><div>
      <section className={s.panel} aria-labelledby="home-waiting"><h2 id="home-waiting">Esperando por você</h2>
        {!h.waiting.length && !h.requests.information && <p className={s.muted}>Nada pendente.</p>}
        <ul className={s.list}>{h.requests.information > 0 && <li><div><b>{h.requests.information === 1 ? 'Uma solicitação precisa' : `${h.requests.information} solicitações precisam`} de informação</b><small>O escritório fez uma pergunta</small></div><button type="button" className={s.secondary} onClick={() => go('requests')}>Responder</button></li>}
          {h.waiting.map(f => file(f, [needNames[f.needs], f.dueOn && `até ${day(f.dueOn)}`].filter(Boolean).join(' · ')))}</ul>
        {h.waitingTotal > h.waiting.length && <button type="button" className={s.link} onClick={() => go('documents')}>Ver todos os {h.waitingTotal}</button>}</section>
      <section className={s.panel} aria-labelledby="home-recent"><h2 id="home-recent">Publicados há pouco</h2>
        {h.recent.length ? <ul className={s.list}>{h.recent.map(f => file(f, `${sectorNames[f.sector]} · ${kindLabel(f)}${f.competence ? ' · ' + period(f.competence) : ''}`))}</ul> : <p className={s.muted}>O escritório ainda não publicou documentos.</p>}</section>
    </div><div>
      <section className={s.panel} aria-labelledby="home-requests"><h2 id="home-requests">Solicitações</h2><div className={s.count}>
        <button type="button" onClick={() => go('requests')}><b>{h.requests.running}</b>em andamento</button><button type="button" data-alert={h.requests.information ? '' : undefined} onClick={() => go('requests')}><b>{h.requests.information}</b>com pergunta</button><button type="button" onClick={() => go('requests')}><b>{h.requests.drafts}</b>{h.requests.drafts === 1 ? 'rascunho' : 'rascunhos'}</button></div></section>
      <section className={s.panel} aria-labelledby="home-next"><h2 id="home-next">Próximas datas</h2>{h.next.length ? <Agenda items={h.next}/> : <p className={s.muted}>Nenhuma data nos próximos dias.</p>}<button type="button" className={s.link} onClick={() => go('calendar')}>Abrir calendário</button></section>
      {unread.length > 0 && <section className={s.panel} aria-labelledby="home-notices"><h2 id="home-notices">Notificações</h2><ul className={s.list}>{unread.slice(0, 5).map(n => <li key={n.id}><div><b>{n.title}</b><small>{n.body}</small></div><button type="button" className={s.link} onClick={() => void run(async () => { await send(`/notifications/${n.id}/read`, 'POST', {}); notices.reload(); })}>Marcar como lida</button></li>)}</ul>{feedback}</section>}
      <section className={s.panel} aria-labelledby="home-news"><h2 id="home-news">Notícias do escritório</h2>{h.news.length ? h.news.map(n => <article key={n.id} className={s.news}><b>{n.title}</b><p>{n.body}</p>{n.url && <a href={n.url} target="_blank" rel="noreferrer">Abrir a fonte ↗</a>} <small className={s.muted}>{day(n.startsOn)} · {sectorNames[n.sector]}</small></article>) : <p className={s.muted}>Sem notícias no momento.</p>}</section>
      {client && <MailChoice/>}
    </div></div></>}</Loading>;
}
/** Choice of the person. The office decides whether these messages exist at all. */
function MailChoice() {
  const {send} = usePortal(), state = useLoad<{enabled: boolean}>(send, '/mail'), {busy, run, feedback} = useAction();
  return <section className={s.panel} aria-labelledby="home-mail"><h2 id="home-mail">Avisos por e-mail</h2><Loading of="a sua escolha" {...state}>{state.data && <Toggle label="Quero receber" hint="Só avisa que há novidade no portal, quando o escritório usa este recurso" value={state.data.enabled} disabled={busy} change={enabled => void run(async () => { await send('/mail', 'PUT', {enabled}); state.reload(); return enabled ? 'Avisos ligados.' : 'Avisos desligados.'; })}/>}</Loading>{feedback}</section>;
}
function Agenda({items}: {items: Mark[]}) {
  return <ul className={s.list}>{items.map((m, i) => <li key={i}><time dateTime={m.date}><span>{m.date.slice(8)}</span>{['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(m.date.slice(5, 7)) - 1]}</time><div><b>{m.title}</b><small>{[calendarKinds[m.kind], m.detail].filter(Boolean).join(' · ')}</small></div></li>)}</ul>;
}
export function CalendarView() {
  const {company, send, version} = usePortal(), [month, setMonth] = useState(thisMonth), [kind, setKind] = useState(''), grid = monthGrid(month), state = useLoad<Mark[]>(send, `/companies/${company.id}/calendar?from=${grid[0]}&to=${grid.at(-1)}`, version);
  const items = (state.data ?? []).filter(m => !kind || m.kind === kind), now = today();
  return <section className={s.panel} aria-label="Calendário">
    <div className={s.bar}><button type="button" className={s.secondary} aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="back" size={17}/></button><h2 className={s.fill} aria-live="polite">{longMonth(month)}</h2>
      <label>Mostrar<select value={kind} onChange={e => setKind(e.target.value)}><option value="">Tudo</option>{Object.entries(calendarKinds).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
      <button type="button" className={s.secondary} onClick={() => setMonth(thisMonth())}>Hoje</button><button type="button" className={s.secondary} aria-label="Próximo mês" onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="right" size={17}/></button></div>
    <Loading of="as datas" {...state}>
      <div className={s.month} aria-hidden="true">{weekdays.map(name => <b key={name}>{name.slice(0, 3)}</b>)}{grid.map(date => { const list = items.filter(m => m.date === date); return <div key={date} data-out={!date.startsWith(month) || undefined} data-today={date === now || undefined}><span>{Number(date.slice(8))}</span>{list.slice(0, 3).map((m, i) => <em key={i} className={s.mark} data-kind={m.kind} title={m.title}>{m.title}</em>)}{list.length > 3 && <small>+{list.length - 3}</small>}</div>; })}</div>
      <h3>Datas de {longMonth(month).toLowerCase()}</h3>{items.some(m => m.date.startsWith(month)) ? <Agenda items={items.filter(m => m.date.startsWith(month))}/> : <p className={s.muted}>Nenhuma data neste mês.</p>}
    </Loading></section>;
}
const employeeStatus: Record<string, string> = {active: 'Ativo', leave: 'Afastado', terminated: 'Desligado'};
export function PeopleView() {
  const {company, send, version, start} = usePortal(), state = useLoad<Employee[]>(send, `/companies/${company.id}/employees`, version);
  if (!company.sectors.includes('PAYROLL')) return <section className={s.panel}><p className={s.muted}>O seu acesso não inclui o setor Pessoal.</p></section>;
  return <><section className={s.panel} aria-labelledby="people-start"><h2 id="people-start">Novo pedido</h2><p className={s.muted}>Os dados são conferidos antes do envio, e o escritório aprova antes de registrar.</p><QuickActions kinds={payrollKinds}/></section>
    <section className={s.panel} aria-labelledby="people-list"><h2 id="people-list">Funcionários</h2><Loading of="os funcionários" {...state}>{state.data && <RecordTable name="funcionários" rows={state.data} titleOf={e => e.name} empty="Nenhum funcionário ativo cadastrado."
      columns={[{label: 'Nome', text: e => e.name}, {label: 'Admissão', text: e => day(e.admission), sort: e => e.admission}, {label: 'Situação', text: e => employeeStatus[e.status] ?? e.status},
        {label: 'Férias', text: e => e.leave ? `Fora até ${day(e.leave.endsOn)}` : e.vacation.days > 0 ? `${e.vacation.days} dias` : `A partir de ${day(e.vacation.firstOn)}`, sort: e => e.vacation.days},
        {label: 'Usar férias até', text: e => day(e.vacation.limit), sort: e => e.vacation.limit ?? '9999'}, {label: 'Matrícula', text: e => e.code, detail: true}, {label: 'Salário', text: e => reais(e.salaryCents), detail: true}, {label: 'Categoria', text: e => e.category ?? '—', detail: true}]}
      actions={company.canWrite ? e => <>{(['VACATION', 'CHANGE', 'ABSENCE', 'TERMINATION'] as Kind[]).map(kind => <button key={kind} type="button" onClick={() => start({kind, employeeId: e.id})}>{kindNames[kind]}</button>)}</> : undefined}/>}</Loading></section></>;
}
export function RequestsView() {
  const {company, send, version} = usePortal(), state = useLoad<RequestRow[]>(send, `/companies/${company.id}/requests`, version), [open, setOpen] = useState('');
  return <><section className={s.panel} aria-labelledby="requests-list"><h2 id="requests-list">Suas solicitações</h2><Loading of="as solicitações" {...state}>{state.data && <RecordTable name="solicitações" rows={state.data} empty="Nenhuma solicitação ainda. Comece pelo Início."
    columns={[{label: 'Pedido', text: r => kindNames[r.kind]}, {label: 'Assunto', text: r => r.subject}, {label: 'Competência', text: r => period(r.competence), sort: r => r.competence ?? ''}, {label: 'Situação', text: r => statusNames[r.status] ?? r.status}, {label: 'Atualizada', text: r => day(r.updatedAt), sort: r => r.updatedAt}, {label: 'Código', text: r => r.code}]}
    actions={r => <button type="button" className={s.secondary} aria-label={`Abrir ${r.code}`} onClick={() => setOpen(r.id)}>Abrir</button>}/>}</Loading></section>
    {open && <RequestDialog id={open} close={() => setOpen('')}/>}</>;
}
type Access = {id: string; name: string; email: string; profile: string; sectors: Sector[]; status: string; you?: boolean};
export function AccessView() {
  const {company, send, client, manage, version, changed} = usePortal(), allowed = company.owner || manage, state = useLoad<Access[]>(send, allowed ? `/companies/${company.id}/people` : null, version), {busy, run, feedback} = useAction();
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [profile, setProfile] = useState('hr'), [code, setCode] = useState('');
  if (!allowed) return <section className={s.panel}><p className={s.muted}>Só o responsável da empresa ou o escritório pode cuidar dos acessos.</p></section>;
  return <section className={s.panel} aria-labelledby="access-title"><h2 id="access-title">Quem acessa {company.name}</h2><p className={s.muted}>Cada pessoa vê só esta empresa e os setores do perfil dela.</p>
    <Loading of="os acessos" {...state}>{state.data && (state.data.length ? <ul className={s.list}>{state.data.map(p => <li key={p.id}><div><b>{p.name || p.email}</b><small>{p.email} · {profileNames[p.profile] ?? p.profile}{p.sectors?.length ? ' · ' + p.sectors.map(x => sectorNames[x]).join(', ') : ''}{p.status === 'invited' ? ' · convite aguardando' : p.status === 'expired' ? ' · convite vencido' : ''}</small></div>
      <button type="button" className={s.danger} disabled={busy} onClick={() => { if (window.confirm(`Retirar o acesso de ${p.name || p.email}?`)) void run(async () => { await send('/people/' + p.id, 'DELETE'); changed(); return 'Acesso retirado.'; }); }}>Retirar</button></li>)}</ul> : <p className={s.muted}>Ninguém da empresa tem acesso ainda.</p>)}</Loading>
    <h3>Dar acesso</h3><form onSubmit={e => { e.preventDefault(); void run(async () => {
      const made = await send<{result: string; code: string | null}>(`/companies/${company.id}/people`, 'POST', {name: name.trim(), email: email.trim(), profile}); setCode(made.code ?? ''); setName(''); setEmail(''); changed();
      return made.code ? 'Convite criado. Envie o código abaixo à pessoa.' : 'Acesso liberado.'; }); }}>
      <div className={s.form}><Text label="Nome" required value={name} change={setName}/><Text label="E-mail" required type="email" max={254} hint="O mesmo que a pessoa usa para entrar" value={email} change={setEmail}/>
        <Select label="Perfil" empty={null} hint={({owner: 'Todos os setores e os acessos', hr: 'Só Pessoal e Geral', finance: 'Fiscal, Contábil e Geral', viewer: 'Vê tudo, sem enviar'} as Record<string, string>)[profile]} options={choices(profileNames).filter(o => !client || o.value !== 'owner')} value={profile} change={setProfile}/></div>
      <div className={s.actions}><button className={s.primary} disabled={busy}>Dar acesso</button></div></form>{feedback}
    {code && <><CopyBox label="Código do convite" value={code}/><p className={s.muted}>A pessoa entra em {window.location.origin}/portal com esse e-mail e informa o código. Ele não aparece de novo.</p></>}
  </section>;
}
