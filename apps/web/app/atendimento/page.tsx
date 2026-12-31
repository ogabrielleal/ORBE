'use client';

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../../components/auth-provider';
import { DetailDialog, Facts } from '../../components/detail-dialog';
import { Icon } from '../../components/icon';
import { Picker } from '../../components/picker';
import { ProductionWorkspace } from '../../components/production-workspace';
import { RecordTable } from '../../components/record-list';
import { PageHeading, Sections, useView } from '../../components/workspace';
import { History, RequestData, RequestFiles } from '../../components/portal/request';
import { AccessView } from '../../components/portal/views';
import { Area, Checks, DateField, FilePick, Loading, Money, PortalProvider, Preview, Select, Text, Toggle, useAction, useLoad, useSend, type Send } from '../../components/portal/ui';
import { regimeChoices } from '../../lib/choices';
import { thisMonth, today } from '../../lib/dates';
import { readUpload } from '../../lib/documents';
import { answerNames, benefitNames, calendarKinds, choices, day, fileKinds, kindLabel, kindNames, needNames, period, reais, sectorNames, shiftDay, statusNames, taxId, uploadKinds, type Company, type RequestDetail, type RequestRow } from '../../lib/portal';
import s from '../../components/portal/portal.module.css';

type Props = {office: Send; client: Send; companies: Company[]; version: number; changed: () => void};
const companyChoices = (list: Company[]) => list.map(c => ({value: c.id, text: c.name, hint: taxId(c.cnpj)})), sectorChoices = choices(sectorNames);

export default function OfficePage() {
  const auth = useAuth();
  if (!auth.authenticated) return <main className="production-shell"><PageHeading id="client"/><p>Entre para atender os clientes.</p><button onClick={() => void auth.login()}>Entrar</button></main>;
  return <main className="production-shell"><PageHeading id="client"/><div className={s.portal}><ProductionWorkspace>{tenant => <Office key={tenant} tenant={tenant}/>}</ProductionWorkspace></div></main>;
}
function Office({tenant}: {tenant: string}) {
  const office = useSend(tenant, '/tenants/current/portal-office'), client = useSend(tenant, '/tenants/current/client-portal'), context = useLoad<{manage: boolean; companies: Company[]}>(client, ''), [view] = useView('client'), [version, bump] = useState(0), changed = useCallback(() => bump(n => n + 1), []), [seen] = useState(() => new Set<string>());
  seen.add(view);
  return <Loading of="as empresas" {...context}>{context.data && (!context.data.manage ? <section className={s.panel}><p>O seu perfil não permite atender o portal. Fale com o administrador do escritório.</p></section> : (() => {
    const props = {office, client, companies: context.data.companies, version, changed};
    return <Sections id="client">{[seen.has('requests') && <Queue key="requests" {...props}/>, seen.has('publications') && <Publications key="publications" {...props}/>, seen.has('news') && <NewsAndDates key="news" {...props}/>, seen.has('access') && <CompanyAccess key="access" {...props}/>]}</Sections>;
  })())}</Loading>;
}

type Queued = RequestRow & {company: string; establishmentId: string; warnings: number};
function Queue({office, client, version, changed}: Props) {
  const [status, setStatus] = useState(''), state = useLoad<Queued[]>(office, '/requests' + (status ? '?status=' + status : ''), version), [open, setOpen] = useState('');
  return <section className={s.panel} aria-labelledby="queue-title"><h2 id="queue-title">Solicitações dos clientes</h2><p className={s.muted}>A aprovação registra os dados no Departamento Pessoal, sem digitar de novo.</p>
    <div className={s.pills} role="group" aria-label="Situação" style={{marginBottom: 12}}>{[['', 'Todas'], ['sent', 'Novas'], ['review', 'Em análise'], ['information', 'Aguardando cliente'], ['approved', 'Aprovadas'], ['rejected', 'Recusadas']].map(([key, text]) => <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key!)}>{text}</button>)}</div>
    <Loading of="as solicitações" {...state}>{state.data && <RecordTable name="solicitações" rows={state.data} empty="Nenhuma solicitação nesta situação."
      columns={[{label: 'Empresa', text: r => r.company}, {label: 'Pedido', text: r => kindNames[r.kind]}, {label: 'Assunto', text: r => r.subject}, {label: 'Competência', text: r => period(r.competence), sort: r => r.competence ?? ''}, {label: 'Situação', text: r => statusNames[r.status] ?? r.status}, {label: 'Avisos', text: r => String(r.warnings || '—'), sort: r => r.warnings}, {label: 'Enviada', text: r => day(r.sentAt), sort: r => r.sentAt ?? ''}]}
      actions={r => <button type="button" className={s.secondary} aria-label={`Analisar ${r.code}`} onClick={() => setOpen(r.id)}>Analisar</button>}/>}</Loading>
    {open && <Review id={open} office={office} client={client} version={version} changed={changed} close={() => setOpen('')}/>}</section>;
}
type Options = {rubrics: {code: string; description: string}[]; hasPack: boolean; types: {code: string; label: string}[]; categoryCode: string; employeeCode: string};
function Review({id, office, client, version, changed, close}: {id: string; office: Send; client: Send; version: number; changed: () => void; close: () => void}) {
  const state = useLoad<RequestDetail>(client, '/requests/' + id, version), r = state.data, waiting = !!r && ['sent', 'review', 'information'].includes(r.status), options = useLoad<Options>(office, waiting ? `/requests/${id}/options` : null), {busy, run, feedback} = useAction();
  const [message, setMessage] = useState(''), [answers, set] = useState<{employeeCode?: string; categoryCode?: string; rubrics: Record<string, string>; only: boolean}>({rubrics: {}, only: false}), o = options.data, launches = r?.kind === 'ENTRIES' || r?.kind === 'TIMESHEET';
  const missing = launches && !answers.only && !!o?.types.some(t => !answers.rubrics[t.code]);
  const decide = (decision: string, text: string) => void run(async () => {
    await office(`/requests/${id}/decision`, 'POST', {decision, revision: r!.revision, ...(message.trim() ? {message: message.trim()} : {}), ...(decision === 'approved' ? {...(r!.kind === 'ADMISSION' ? {employeeCode: (answers.employeeCode ?? o?.employeeCode ?? '').trim(), categoryCode: (answers.categoryCode ?? o?.categoryCode ?? '').trim()} : {}), ...(launches ? answers.only ? {apply: false} : {rubrics: answers.rubrics} : {})} : {})});
    setMessage(''); changed(); return text;
  });
  return <DetailDialog title={r ? `${kindNames[r.kind]} · ${r.subject}` : 'Solicitação'} subtitle={r ? `${r.code} · ${r.company}` : ''} status={r ? statusNames[r.status] : undefined} close={close}>
    <div className={s.portal}><Loading of="a solicitação" {...state}>{r && <><RequestData request={r}/>{r.data.justification && <><h3>Justificativa do cliente</h3><p>{r.data.justification}</p></>}<Checks list={r.checks}/><RequestFiles documents={r.documents} send={client}/><h3>Histórico</h3><History events={r.events}/>
      {waiting && <section aria-label="Decisão"><h3>Decisão</h3>
        {o && r.kind === 'ADMISSION' && <div className={s.form}><Text label="Matrícula" required max={40} value={answers.employeeCode ?? o.employeeCode} change={employeeCode => set({...answers, employeeCode})}/><Text label="Categoria na folha" required max={40} hint="Código usado nas regras da folha" value={answers.categoryCode ?? o.categoryCode} change={categoryCode => set({...answers, categoryCode})}/></div>}
        {o && launches && o.types.length > 0 && <>{o.rubrics.length > 0 ? <div className={s.form}>{o.types.map(t => <Select key={t.code} label={`Rubrica de ${t.label}`} required={!answers.only} disabled={answers.only} options={o.rubrics.map(x => ({value: x.code, text: `${x.code} · ${x.description}`}))} value={answers.rubrics[t.code] ?? ''} change={code => set({...answers, rubrics: {...answers.rubrics, [t.code]: code}})}/>)}</div> : <p className={s.muted}>{o.hasPack ? 'O pacote de folha desta empresa não tem rubricas.' : 'Não há pacote de folha aprovado para esta competência.'} Dá para aprovar só o recebimento e lançar depois.</p>}
          <Toggle label="Aprovar sem lançar na folha" hint="O pedido fica aprovado e o lançamento é feito no Departamento Pessoal" value={answers.only} change={only => set({...answers, only})}/></>}
        <Area label="Mensagem ao cliente" hint="Obrigatória para pedir informação ou recusar" max={2000} value={message} change={setMessage}/>{feedback}
        <div className={s.actions}><button type="button" className={s.primary} disabled={busy || !o || missing || r.status === 'information'} onClick={() => decide('approved', 'Aprovada.')}>Aprovar</button>{r.status === 'sent' && <button type="button" className={s.secondary} disabled={busy} onClick={() => decide('review', 'Em análise.')}>Iniciar análise</button>}
          <button type="button" className={s.secondary} disabled={busy || !message.trim()} onClick={() => decide('information', 'Pergunta enviada.')}>Pedir informação</button><button type="button" className={s.danger} disabled={busy || !message.trim()} onClick={() => decide('rejected', 'Recusada.')}>Recusar</button></div></section>}
      {!waiting && feedback}</>}</Loading></div></DetailDialog>;
}

type Rule = {report: string; label: string; when: string; mode: string};
type OfficeFile = {id: string; documentId: string; establishmentId: string; company: string; sector: keyof typeof sectorNames; competence: string | null; kind: string; title: string; direction: string | null; origin: string; dueOn: string | null; needs: string; warning: string | null; publishedAt: string | null; importedAt?: string | null; createdAt: string; viewers: number; answer: {action: string; at: string; by: string | null; note: string | null} | null};
const notes = ['NFE', 'NFCE', 'NFSE', 'CTE'];
function Publications({office, client, companies, version, changed}: Props) {
  const rules = useLoad<Rule[]>(office, '/publication-rules', version), files = useLoad<OfficeFile[]>(office, '/files', version), {busy, run, feedback} = useAction(), [report, setReport] = useState('PAYROLL_SUMMARY'), [competence, setCompetence] = useState(thisMonth), [company, setCompany] = useState(''), [open, setOpen] = useState('');
  const file = files.data?.find(f => f.id === open), waiting = Object.entries((files.data ?? []).filter(f => f.origin === 'client' && f.sector === 'FISCAL' && !f.importedAt && notes.includes(f.kind)).reduce<Record<string, {company: string; count: number}>>((all, f) => ({...all, [f.establishmentId]: {company: f.company, count: (all[f.establishmentId]?.count ?? 0) + 1}}), {})), second = useAction();
  return <><Publish office={office} companies={companies} changed={changed}/>
    <section className={s.panel} aria-labelledby="rules-title"><h2 id="rules-title">Relatórios do sistema</h2><p className={s.muted}>O sistema gera o PDF e guarda na pasta certa. Comece desligado ou com revisão.</p>
      <Loading of="as regras" {...rules}>{rules.data?.map(rule => <div key={rule.report} className={s.bar}><div className={s.fill}><b>{rule.label}</b><div className={s.muted}>Quando houver {rule.when}</div></div><label>Publicação<select value={rule.mode} disabled={busy} onChange={e => { const mode = e.target.value; if (mode === 'automatic' && !window.confirm(`Publicar ${rule.label} para todos os clientes sem revisão, assim que ficar pronto?`)) return; void run(async () => { await office('/publication-rules', 'PUT', {report: rule.report, mode}); changed(); return 'Regra salva.'; }); }}><option value="off">Desligada</option><option value="review">Gerar para revisar</option><option value="automatic">Publicar sozinho</option></select></label></div>)}</Loading>
      <h3>Gerar agora</h3><div className={s.form}><Select label="Relatório" empty={null} options={(rules.data ?? []).map(r => ({value: r.report, text: r.label}))} value={report} change={setReport}/><Text label="Competência" type="month" value={competence} change={setCompetence}/><Picker label="Empresa" placeholder="Todas" options={companyChoices(companies)} value={company} change={setCompany}/></div>
      <div className={s.actions}><button type="button" className={s.primary} disabled={busy || !competence} onClick={() => void run(async () => { const made = await office<{message: string}>('/reports', 'POST', {report, competence, ...(company ? {establishmentId: company} : {}), publish: false}); changed(); return made.message; })}>Gerar para revisar</button></div>{feedback}</section>
    <section className={s.panel} aria-labelledby="published-title"><h2 id="published-title">Documentos no portal</h2>
      {waiting.length > 0 && <><h3>Notas de clientes para importar no Fiscal</h3><ul className={s.list}>{waiting.map(([id, w]) => <li key={id}><div><b>{w.company}</b><small>{w.count === 1 ? '1 nota' : `${w.count} notas`}</small></div><button type="button" className={s.secondary} disabled={second.busy} onClick={() => void second.run(async () => {
        const done = await office<{imported: number; failed: {name: string; text: string}[]; more: boolean}>(`/companies/${id}/import-notes`, 'POST', {}); changed();
        const text = `${done.imported === 1 ? '1 nota importada' : `${done.imported} notas importadas`}.${done.more ? ' Ainda há notas: importe de novo para continuar.' : ''}`;
        if (done.failed.length) throw new Error(`${text} ${done.failed.length === 1 ? 'Uma não entrou' : `${done.failed.length} não entraram`}: ${done.failed.slice(0, 5).map(f => `${f.name}: ${f.text}`).join(' ')}`);
        return text; })}>Importar todas</button></li>)}</ul></>}{second.feedback}<Loading of="os documentos" {...files}>{files.data && <RecordTable name="documentos" rows={files.data} empty="Nenhum documento enviado ou gerado."
      columns={[{label: 'Empresa', text: f => f.company}, {label: 'Documento', text: f => f.title}, {label: 'Tipo', text: f => kindLabel(f as never)}, {label: 'Competência', text: f => period(f.competence), sort: f => f.competence ?? ''}, {label: 'Situação', text: f => f.answer?.action === 'contested' ? 'Correção pedida' : f.origin === 'client' ? 'Recebido do cliente' : f.publishedAt ? 'Publicado' : 'Para revisar'}, {label: 'Resposta', text: f => f.answer ? answerNames[f.answer.action] ?? '—' : f.needs === 'none' ? '—' : 'Aguardando'}]}
      actions={f => <button type="button" className={s.secondary} aria-label={`Abrir ${f.title}`} onClick={() => setOpen(f.id)}>Abrir</button>}/>}</Loading></section>
    {file && <FileDialog key={file.id} file={file} office={office} client={client} changed={changed} close={() => setOpen('')}/>}</>;
}
function FileDialog({file, office, client, changed, close}: {file: OfficeFile; office: Send; client: Send; changed: () => void; close: () => void}) {
  const {busy, run, feedback} = useAction(), [form, set] = useState({title: file.title, sector: file.sector as string, kind: file.kind, competence: file.competence ?? '', dueOn: file.dueOn ?? '', needs: file.needs}), mine = file.origin !== 'client', note = notes.includes(file.kind);
  const change = (body: Record<string, unknown>, text: string, leave = false) => void run(async () => { await office('/files/' + file.id, 'PATCH', body); changed(); if (leave) close(); return text; });
  return <DetailDialog title={file.title} subtitle={`${file.company} · ${sectorNames[file.sector]}`} close={close}><div className={s.portal}>
    {file.warning && <p className={s.muted}>{file.warning}</p>}{file.answer && <p className={s.success}>{answerNames[file.answer.action]}{file.answer.by ? ` por ${file.answer.by}` : ''} em {day(file.answer.at)}{file.answer.note ? `: ${file.answer.note}` : ''}</p>}
    <Facts items={[{label: 'Origem', value: ({client: 'Cliente', office: 'Escritório', system: 'Gerado pelo sistema'} as Record<string, string>)[file.origin] ?? file.origin}, {label: 'Publicado', value: file.publishedAt ? day(file.publishedAt) : 'Ainda não'}, {label: 'Pessoas que abriram', value: String(file.viewers)}]}/>
    <h3>Classificação</h3><div className={s.form}><Text label="Nome" max={180} value={form.title} change={title => set({...form, title})}/><Select label="Setor" empty={null} options={sectorChoices} value={form.sector} change={sector => set({...form, sector})}/><Select label="Tipo" empty={null} options={choices(fileKinds)} value={form.kind} change={kind => set({...form, kind})}/><Text label="Competência" type="month" value={form.competence} change={competence => set({...form, competence})}/>
      {mine && <><DateField label="Vencimento" value={form.dueOn} change={dueOn => set({...form, dueOn})}/><Select label="O cliente precisa" empty={null} options={choices(needNames)} value={form.needs} change={needs => set({...form, needs})}/></>}</div>
    <div className={s.actions}>{mine && !file.publishedAt && <button type="button" className={s.primary} disabled={busy} onClick={() => change({publish: true}, 'Publicado para o cliente.')}>Publicar</button>}<button type="button" className={s.secondary} disabled={busy || form.title.trim().length < 2} onClick={() => change({title: form.title.trim(), sector: form.sector, kind: form.kind, competence: form.competence || null, ...(mine ? {dueOn: form.dueOn || null, needs: form.needs} : {})}, 'Classificação salva.')}>Salvar classificação</button>
      {!mine && note && !file.importedAt && <button type="button" className={s.secondary} disabled={busy} onClick={() => void run(async () => { await office(`/files/${file.id}/import`, 'POST', {}); changed(); return 'Nota importada no Fiscal.'; })}>Importar no Fiscal</button>}
      {mine && <button type="button" className={s.danger} disabled={busy} onClick={() => { if (window.confirm('Retirar este documento do portal? O arquivo continua guardado no escritório.')) change({remove: true}, 'Retirado do portal.', true); }}>Retirar do portal</button>}</div>{feedback}
    <h3>Arquivo</h3><Preview path={`/files/${file.id}/content`} send={client} title={file.title}/></div></DetailDialog>;
}
function Publish({office, companies, changed}: Pick<Props, 'office' | 'companies' | 'changed'>) {
  const {busy, run, feedback} = useAction(), [form, set] = useState({company: '', sector: 'FISCAL', kind: 'TAX_GUIDE', competence: thisMonth(), dueOn: '', needs: 'none', title: '', publish: true});
  return <section className={s.panel} aria-labelledby="publish-title"><h2 id="publish-title">Publicar documento</h2><p className={s.muted}>Guia, holerite, contrato ou outro arquivo para um cliente.</p>
    <div className={s.form}><Picker label="Empresa" required options={companyChoices(companies)} placeholder="Digite o nome" value={form.company} change={company => set({...form, company})}/><Select label="Setor" empty={null} options={sectorChoices} value={form.sector} change={sector => set({...form, sector})}/><Select label="Tipo" empty={null} options={uploadKinds.map(value => ({value, text: fileKinds[value]!}))} value={form.kind} change={kind => set({...form, kind})}/>
      <Text label="Competência" type="month" value={form.competence} change={competence => set({...form, competence})}/><DateField label="Vencimento" value={form.dueOn} change={dueOn => set({...form, dueOn})}/><Select label="O cliente precisa" empty={null} options={choices(needNames)} value={form.needs} change={needs => set({...form, needs})}/><Text label="Nome do documento" max={180} hint="Vazio usa o nome do arquivo" value={form.title} change={title => set({...form, title})}/>
      <div className={s.toggles}><Toggle label="Publicar agora" hint="Desmarcado, fica para revisar" value={form.publish} change={publish => set({...form, publish})}/></div></div>
    <div className={s.actions}><FilePick primary label="Escolher arquivo" accept=".pdf,.png,.jpg,.jpeg,.xml,.csv,.txt,.docx,.xlsx" disabled={busy || !companies.some(c => c.id === form.company)} pick={list => void run(async () => {
      const made = await office<{duplicate: boolean; title: string}>(`/companies/${form.company}/files`, 'POST', {...await readUpload(list[0]!), sector: form.sector, kind: form.kind, needs: form.needs, publish: form.publish, ...(form.competence ? {competence: form.competence} : {}), ...(form.dueOn ? {dueOn: form.dueOn} : {}), ...(form.title.trim() ? {title: form.title.trim()} : {})});
      changed(); return made.duplicate ? 'Este arquivo já estava no portal desta empresa.' : `${made.title}: ${form.publish ? 'publicado' : 'guardado para revisar'}.`;
    })}/></div>{busy && <p role="status" className={s.muted}>Enviando…</p>}{feedback}</section>;
}

type Channel = {mode: string; preview: {subject: string; text: string}};
type MailPerson = {id: string; name: string; sectors: (keyof typeof sectorNames)[]; receives: boolean; you: boolean};
type Mail = {ready: boolean; clients: Channel; team: Channel; mine: boolean; people: MailPerson[]};
const mailTexts = {clients: {label: 'Aos clientes', hint: 'Chamam de volta ao portal quando há documento ou resposta nova. Cada pessoa pode desligar os seus.', ask: 'Ligar os avisos por e-mail para todos os clientes com acesso ao portal?'},
  team: {label: 'À equipe', hint: 'Avisam quem atende o portal que chegou solicitação ou mensagem de cliente ainda sem resposta.', ask: 'Ligar os avisos por e-mail para toda a equipe que atende o portal?'}};
const allSectors = Object.keys(sectorNames) as (keyof typeof sectorNames)[], sectorList = (list: MailPerson['sectors']) => list.map(x => sectorNames[x]).join(', ');
function TeamSectors({people, busy, save}: {people: MailPerson[]; busy: boolean; save: (person: string, sectors: MailPerson['sectors']) => void}) {
  const [open, setOpen] = useState(''), [chosen, choose] = useState<MailPerson['sectors']>([]), missing = allSectors.filter(x => !people.some(p => p.receives && p.sectors.includes(x)));
  return <div role="group" aria-label="Quem recebe"><b>Quem recebe</b><ul className={s.list}>{people.map(p => <li key={p.id}><div><b>{p.name}{p.you && ' (você)'}</b>
    {open === p.id ? <><fieldset className={s.toggles}><legend>Avisar sobre</legend>{allSectors.map(x => <Toggle key={x} label={sectorNames[x]} value={chosen.includes(x)} disabled={busy} change={on => choose(list => allSectors.filter(y => y === x ? on : list.includes(y)))}/>)}</fieldset>
      {!chosen.length && <small>Escolha pelo menos um setor.</small>}<div className={s.actions}><button type="button" className={s.primary} disabled={busy || !chosen.length} onClick={() => { save(p.id, chosen); setOpen(''); }}>Salvar setores</button><button type="button" className={s.secondary} disabled={busy} onClick={() => setOpen('')}>Cancelar</button></div></>
      : <small>{p.sectors.length === allSectors.length ? 'Todos os setores' : sectorList(p.sectors)}{!p.receives && ' · desligou os avisos'}</small>}</div>
    {open !== p.id && <button type="button" className={s.secondary} disabled={busy} aria-label={`Escolher setores de ${p.name}`} onClick={() => { choose(p.sectors); setOpen(p.id); }}>Escolher setores</button>}</li>)}</ul>
    {missing.length > 0 && <p className={s.muted}>Ninguém recebe avisos destes setores: {sectorList(missing)}.</p>}</div>;
}
function MailNotices({office}: Pick<Props, 'office'>) {
  const state = useLoad<Mail>(office, '/mail'), {busy, run, feedback} = useAction(), m = state.data;
  const save = (path: string, body: object, text: string) => void run(async () => { await office(path, 'PUT', body); state.reload(); return text; });
  return <section className={s.panel} aria-labelledby="mail-title"><h2 id="mail-title">Avisos por e-mail</h2><p className={s.muted}>O e-mail só diz que há novidade. Nomes e detalhes ficam no sistema.</p>
    <Loading of="os avisos por e-mail" {...state}>{m && <>{!m.ready && <p className={s.muted}>O servidor de e-mail ainda não foi configurado. Nada é enviado até lá.</p>}
      {(['clients', 'team'] as const).map(audience => { const {mode, preview} = m[audience], text = mailTexts[audience]; return <div key={audience} role="group" aria-label={text.label}><div className={s.bar}><div className={s.fill}><b>{text.label}</b><div className={s.muted}>{text.hint}</div></div><label>Envio<select value={mode} disabled={busy} onChange={e => { const next = e.target.value; if (mode === 'off' && !window.confirm(text.ask)) return; save('/mail', {audience, mode: next}, 'Escolha salva.'); }}><option value="off">Desligado</option><option value="soon">A cada novidade, no máximo um por hora</option><option value="daily">Um resumo por dia, a partir das 8h</option></select></label></div>
        <details><summary>Ver como fica o e-mail</summary><p><b>{preview.subject}</b></p><p style={{whiteSpace: 'pre-line'}}>{preview.text}</p></details></div>; })}
      <TeamSectors people={m.people} busy={busy} save={(person, sectors) => save('/mail/people/' + person, {sectors}, 'Setores salvos.')}/>
      <Toggle label="Quero receber os avisos da equipe" hint="Vale só para você" value={m.mine} disabled={busy} change={enabled => save('/mail/mine', {enabled}, enabled ? 'Você vai receber os avisos.' : 'Você não vai receber os avisos.')}/></>}</Loading>{feedback}</section>;
}

type NewsRow = {id: string; title: string; body: string; url: string | null; sector: keyof typeof sectorNames; regime: string | null; startsOn: string; endsOn: string; company: string | null};
type EventRow = {id: string; title: string; kind: string; sector: keyof typeof sectorNames; date: string; notes: string | null; company: string | null};
function NewsAndDates({office, companies, version, changed}: Props) {
  const news = useLoad<NewsRow[]>(office, '/news', version), events = useLoad<EventRow[]>(office, '/events', version), first = useAction(), second = useAction(), blank = {title: '', body: '', url: '', establishmentId: '', regime: '', sector: 'GENERAL', endsOn: shiftDay(today(), 30)}, empty = {title: '', date: '', kind: 'DEADLINE', sector: 'GENERAL', establishmentId: '', notes: ''};
  const [n, setN] = useState(blank), [e, setE] = useState(empty), full = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([, v]) => v));
  const remove = (action: typeof first, path: string, text: string) => { if (window.confirm(text)) void action.run(async () => { await office(path, 'DELETE'); changed(); return 'Retirado.'; }); };
  const row = (key: string, title: ReactNode, detail: string, onRemove: () => void) => <li key={key}><div><b>{title}</b><small>{detail}</small></div><button type="button" className={s.danger} onClick={onRemove}>Retirar</button></li>;
  return <><div className={s.columns}><section className={s.panel} aria-labelledby="news-title"><h2 id="news-title">Notícias</h2><p className={s.muted}>Aparecem no Início dos clientes escolhidos.</p>
      <form onSubmit={event => { event.preventDefault(); void first.run(async () => { await office('/news', 'POST', full(n)); setN(blank); changed(); return 'Notícia publicada.'; }); }}><div className={s.form}><Text label="Título" required wide value={n.title} change={title => setN({...n, title})}/><Area label="Texto" required max={2000} value={n.body} change={body => setN({...n, body})}/><Text label="Endereço da fonte" type="url" hint="Só https" value={n.url} change={url => setN({...n, url})}/>
        <Picker label="Empresa" placeholder="Todas" options={companyChoices(companies)} value={n.establishmentId} change={establishmentId => setN({...n, establishmentId})}/><Select label="Regime" empty="Todos" options={regimeChoices} value={n.regime} change={regime => setN({...n, regime})}/><Select label="Setor" empty={null} options={sectorChoices} value={n.sector} change={sector => setN({...n, sector})}/><DateField label="Mostrar até" required value={n.endsOn} change={endsOn => setN({...n, endsOn})}/></div>
        <div className={s.actions}><button className={s.primary} disabled={first.busy}>Publicar notícia</button></div></form>{first.feedback}
      <h3>Publicadas</h3><Loading of="as notícias" {...news}>{news.data?.length ? <ul className={s.list}>{news.data.map(x => row(x.id, x.title, `${x.company ?? 'Todas as empresas'} · ${sectorNames[x.sector]} · até ${day(x.endsOn)}`, () => remove(first, '/news/' + x.id, 'Retirar esta notícia?')))}</ul> : <p className={s.muted}>Nenhuma notícia.</p>}</Loading></section>
    <section className={s.panel} aria-labelledby="dates-title"><h2 id="dates-title">Calendário</h2><p className={s.muted}>Prazos, feriados locais e eventos. Férias, vencimentos e feriados nacionais entram sozinhos.</p>
      <form onSubmit={event => { event.preventDefault(); void second.run(async () => { await office('/events', 'POST', full(e)); setE(empty); changed(); return 'Data incluída.'; }); }}><div className={s.form}><Text label="Título" required wide value={e.title} change={title => setE({...e, title})}/><DateField label="Data" required value={e.date} change={date => setE({...e, date})}/><Select label="Tipo" empty={null} options={choices({DEADLINE: 'Prazo', EVENT: 'Evento', HOLIDAY: 'Feriado local'})} value={e.kind} change={kind => setE({...e, kind})}/>
        <Picker label="Empresa" placeholder="Todas" options={companyChoices(companies)} value={e.establishmentId} change={establishmentId => setE({...e, establishmentId})}/><Select label="Setor" empty={null} options={sectorChoices} value={e.sector} change={sector => setE({...e, sector})}/><Text label="Observação" wide max={1000} value={e.notes} change={notes => setE({...e, notes})}/></div>
        <div className={s.actions}><button className={s.primary} disabled={second.busy}>Incluir data</button></div></form>{second.feedback}
      <h3>Próximas</h3><Loading of="as datas" {...events}>{events.data?.length ? <ul className={s.list}>{events.data.map(x => row(x.id, x.title, `${day(x.date)} · ${calendarKinds[x.kind] ?? x.kind} · ${x.company ?? 'Todas as empresas'}`, () => remove(second, '/events/' + x.id, 'Retirar esta data?')))}</ul> : <p className={s.muted}>Nenhuma data incluída.</p>}</Loading></section></div><MailNotices office={office}/></>;
}

type Settings = {company: string; payrollDay: number; benefits: {id: string; kind: string; name: string; amountCents: string | null; discountBps: number | null; active: boolean}[]};
function CompanyAccess({office, client, companies, version, changed}: Props) {
  const [id, setId] = useState(companies[0]?.id ?? ''), company = companies.find(c => c.id === id), state = useLoad<Settings>(office, company ? `/companies/${company.id}/settings` : null, version), {busy, run, feedback} = useAction(), [payrollDay, setDay] = useState(''), blank = {kind: 'HEALTH', name: '', amountCents: '', percent: ''}, [b, setB] = useState(blank);
  const value = useMemo(() => company ? {company, client: false, manage: true, send: client, version, changed, start: () => undefined, go: () => undefined} : null, [company, client, version, changed]);
  const bps = b.percent.trim() ? Math.round(Number(b.percent.replace(',', '.')) * 100) : null;
  return <><section className={s.panel}><Picker label="Empresa" options={companyChoices(companies)} value={id} change={setId}/></section>
    {value && company && <><PortalProvider value={value} key={company.id}><AccessView/></PortalProvider>
      <section className={s.panel} aria-labelledby="settings-title"><h2 id="settings-title">Folha e benefícios de {company.name}</h2><Loading of="as configurações" {...state}>{state.data && <>
        <form className={s.bar} onSubmit={e => { e.preventDefault(); void run(async () => { await office(`/companies/${company.id}/settings`, 'PUT', {payrollDay: Number(payrollDay || state.data!.payrollDay)}); setDay(''); changed(); return 'Prazo salvo.'; }); }}><label>Dia limite para lançamentos da folha<input type="number" min={1} max={28} required value={payrollDay || state.data.payrollDay} onChange={e => setDay(e.target.value)}/></label><button className={s.secondary} disabled={busy}>Salvar</button></form>
        <h3>Benefícios oferecidos na admissão</h3>{state.data.benefits.length ? <ul className={s.list}>{state.data.benefits.map(x => <li key={x.id}><div><b>{x.name}</b><small>{[benefitNames[x.kind], x.amountCents && reais(x.amountCents), x.discountBps && `desconto de ${String(x.discountBps / 100).replace('.', ',')}% do salário`, !x.active && 'fora da lista'].filter(Boolean).join(' · ')}</small></div><button type="button" className={s.secondary} disabled={busy} onClick={() => void run(async () => { await office('/benefits/' + x.id, 'PATCH', {active: !x.active}); changed(); return 'Salvo.'; })}>{x.active ? 'Retirar da lista' : 'Voltar à lista'}</button></li>)}</ul> : <p className={s.muted}>Nenhum benefício. Inclua para o cliente escolher na admissão.</p>}
        <form onSubmit={e => { e.preventDefault(); void run(async () => { if (bps !== null && !(bps >= 0 && bps <= 10000)) throw new Error('Confira o desconto em %.'); await office(`/companies/${company.id}/benefits`, 'POST', {kind: b.kind, name: b.name.trim(), amountCents: b.amountCents || null, discountBps: bps}); setB(blank); changed(); return 'Benefício incluído.'; }); }}><div className={s.form}><Select label="Tipo" empty={null} options={choices(benefitNames)} value={b.kind} change={kind => setB({...b, kind})}/><Text label="Nome" required max={120} value={b.name} change={name => setB({...b, name})}/><Money label="Valor mensal" value={b.amountCents} change={amountCents => setB({...b, amountCents})}/><Text label="Desconto do salário (%)" max={6} value={b.percent} change={percent => setB({...b, percent})}/></div><div className={s.actions}><button className={s.primary} disabled={busy || b.name.trim().length < 2}><Icon name="check" size={16}/>Incluir benefício</button></div></form></>}</Loading>{feedback}</section></>}</>;
}
