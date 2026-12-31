'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { thisMonth } from '../../lib/dates';
import { attachmentNames, attachmentsFor, changeNames, codes, day, entryNames, kindNames, leaveNames, minutesText, moment, period, reais, reasonNames, statusNames, weekdays, type Check, type Employee, type RequestDetail } from '../../lib/portal';
import { entryText, fromSaved, newForm, toPayload, type Form } from '../../lib/portal-forms';
import type { Choice } from '../../lib/choices';
import { DetailDialog, Facts } from '../detail-dialog';
import { admissionSteps, AdmissionForm, forms, TerminationPreview } from './forms';
import { Area, Attachments, Checks, CopyBox, Loading, Preview, useAction, useLoad, usePortal, type Send, type Sent, type Task } from './ui';
import s from './portal.module.css';

/** New request, or a draft opened again. The same rules that decide the sending answer while it is filled in. */
export function RequestForm({task}: {task: Task}) {
  const {company, send} = usePortal(), saved = useLoad<RequestDetail>(send, task.id ? '/requests/' + task.id : null), employees = useLoad<Employee[]>(send, task.kind === 'GENERAL' || task.kind === 'ADMISSION' ? null : `/companies/${company.id}/employees`);
  const ready = !task.id || saved.data, needsPeople = task.kind !== 'GENERAL' && task.kind !== 'ADMISSION';
  if (!ready) return <section className={s.panel}><Loading of="a solicitação" {...saved}>{null}</Loading></section>;
  if (needsPeople && !employees.data) return <section className={s.panel}><Loading of="os funcionários" {...employees}>{null}</Loading></section>;
  return <Editor task={task} saved={saved.data} employees={employees.data ?? []}/>;
}
function Editor({task, saved, employees}: {task: Task; saved: RequestDetail | null; employees: Employee[]}) {
  const {company, send, start, changed, go} = usePortal(), {busy, run, feedback} = useAction();
  const [form, setForm] = useState<Form>(() => saved ? fromSaved(task.kind, saved, thisMonth()) : {...newForm(task.kind, thisMonth(), task.employeeId), sector: company.sectors.includes('GENERAL') ? 'GENERAL' : company.sectors[0] ?? 'GENERAL'});
  const [documents, setDocuments] = useState<Sent[]>(saved?.documents ?? []), [stored, setStored] = useState(saved ? {id: saved.id, revision: saved.revision, status: saved.status, code: saved.code} : null);
  const [answer, setAnswer] = useState<{checks: Check[]; details: Record<string, any>}>({checks: saved?.checks ?? [], details: saved?.details ?? {}}), [checking, setChecking] = useState(false), [problem, setProblem] = useState(''), [step, setStep] = useState(0), touched = useRef(false);
  const set = useCallback((update: (current: Form) => Form) => { touched.current = true; setForm(update); }, []);
  const result = toPayload(task.kind, form), body = 'payload' in result ? {...result.payload, documents: documents.map(({id, kind}) => ({id, kind}))} : null, key = body ? JSON.stringify(body) : '';
  useEffect(() => {
    if (!key) { setAnswer({checks: [], details: {}}); setProblem(''); setChecking(false); return; }
    let active = true; setChecking(true);
    const timer = setTimeout(() => {
      send<{checks: Check[]; details: Record<string, any>}>(`/companies/${company.id}/check`, 'POST', {kind: task.kind, ...JSON.parse(key)})
        .then(value => { if (active) { setAnswer(value); setProblem(''); } }, error => { if (active) { setAnswer({checks: [], details: {}}); setProblem(error instanceof Error ? error.message : 'Não foi possível conferir.'); } })
        .finally(() => { if (active) setChecking(false); });
    }, 600);
    return () => { active = false; clearTimeout(timer); };
  }, [key, company.id, send, task.kind]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (touched.current) event.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, []);
  const {checks, details} = answer, blocked = checks.some(c => c.level === 'block'), warned = checks.some(c => c.level === 'warn'), justified = String(form.data.justification ?? '').trim().length >= 5, admission = task.kind === 'ADMISSION', Body = forms[task.kind];
  async function save(submit: boolean) {
    if (!body) return;
    const {sector, ...rest} = body as typeof body & {sector?: string};
    const next = stored ? await send<{id: string; code: string; revision: number; status: string}>('/requests/' + stored.id, 'PUT', {...rest, revision: stored.revision, submit})
      : await send<{id: string; code: string; revision: number; status: string}>(`/companies/${company.id}/requests`, 'POST', {kind: task.kind, ...(sector ? {sector} : {}), ...rest, submit});
    touched.current = false; setStored({id: next.id, revision: next.revision, status: next.status, code: next.code}); changed();
    return next;
  }
  const leave = () => { if (!touched.current || window.confirm('Há alterações que não foram salvas. Sair mesmo assim?')) start(null); };
  return <section className={s.panel} aria-labelledby="request-title">
    <div className={s.panelHead}><div><h2 id="request-title">{kindNames[task.kind]}</h2><span className={s.muted}>{company.name}{stored ? ` · ${stored.code} · ${statusNames[stored.status]}` : ''}</span></div>
      <button type="button" className={s.secondary} onClick={leave}>Voltar</button></div>
    {saved?.status === 'information' && <p className={s.error}>{saved.events.filter(e => e.status === 'information' && !e.fromClient).at(-1)?.message}</p>}
    {admission && <ol className={s.steps} aria-label="Etapas">{admissionSteps.map((name, i) => <li key={name}><button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>{i + 1}. {name}</button></li>)}</ol>}
    {admission ? step < 5 && <AdmissionForm form={form} set={set} employees={[]} details={details} step={step} disabled={busy}/> : Body && <Body form={form} set={set} employees={employees} details={details} disabled={busy}/>}
    {admission && step === 0 && <CandidateLink send={send} stored={stored} prepare={() => save(false)} apply={person => set(c => ({...c, data: {...c.data, person: {...c.data.person, ...person}}}))}/>}
    {(!admission || step === 5) && <><h3>Documentos</h3><Attachments kinds={attachmentsFor[task.kind]} names={attachmentNames} value={documents} change={update => { touched.current = true; setDocuments(update); }} disabled={busy}
      upload={file => send<{id: string}>(`/companies/${company.id}/attachments`, 'POST', {...file, sector: task.kind === 'GENERAL' ? form.sector : 'PAYROLL'})}/></>}
    {'missing' in result ? <p className={s.muted} style={{marginTop: 14}}>{result.missing}</p> : problem ? <p role="alert" className={s.error}>{problem}</p> : (!admission || step === 5) && <Checks list={checks}/>}
    {(warned || form.data.justification) && (!admission || step === 5) && <div className={s.form}><Area label="Justificativa para os avisos" required={warned} value={form.data.justification} change={justification => set(c => ({...c, data: {...c.data, justification}}))} disabled={busy}/></div>}
    {feedback}
    <div className={s.actions}>
      {admission && step > 0 && <button type="button" className={s.secondary} onClick={() => setStep(step - 1)}>Etapa anterior</button>}
      {admission && step < 5 ? <button type="button" className={s.primary} onClick={() => setStep(step + 1)}>Continuar</button>
        : <button type="button" className={s.primary} disabled={busy || !body || checking || !!problem || blocked || (warned && !justified)} onClick={() => void run(async () => { await save(true); start(null); go('requests'); })}>{busy ? 'Aguarde…' : checking ? 'Conferindo…' : 'Enviar ao escritório'}</button>}
      <button type="button" className={s.secondary} disabled={busy || !body || !!problem} onClick={() => void run(async () => { await save(false); return 'Rascunho salvo.'; })}>Salvar rascunho</button>
    </div>
  </section>;
}
/** The candidate fills in the own data in a page without sign-in. The link works once and expires. */
function CandidateLink({send, stored, prepare, apply}: {send: Send; stored: {id: string} | null; prepare: () => Promise<{id: string} | undefined>; apply: (person: Record<string, any>) => void}) {
  const {busy, run, feedback} = useAction(), [link, setLink] = useState(''), state = useLoad<{status: string; receivedAt: string | null; data: Record<string, any> | null}>(send, stored ? `/requests/${stored.id}/candidate` : null);
  return <section className={s.panel} aria-label="Link para o candidato"><h3 style={{marginTop: 0}}>Prefere que a pessoa preencha?</h3>
    <p className={s.muted}>Envie um link para ela informar os próprios dados e dependentes, sem precisar de senha. Você confere antes de enviar ao escritório.</p>
    {state.data?.status === 'waiting' && !link && <p>Há um link aguardando resposta.</p>}
    {state.data?.status === 'received' && state.data.data && <p><b>Dados recebidos{state.data.receivedAt ? ' em ' + moment(state.data.receivedAt) : ''}.</b> <button type="button" className={s.link} onClick={() => apply(state.data!.data!)}>Usar no formulário</button></p>}
    {link && <CopyBox label="Link para enviar à pessoa" value={link}/>}{feedback}
    <button type="button" className={s.secondary} disabled={busy} onClick={() => void run(async () => {
      const id = (await prepare())?.id; if (!id) throw new Error('Salve o rascunho antes de criar o link.');
      const made = await send<{token: string; days: number}>(`/requests/${id}/candidate`, 'POST', {});
      setLink(`${window.location.origin}/admissao#${made.token}`); return `Link criado. Vale por ${made.days} dias e para uma resposta.`;
    })}>{link || state.data?.status === 'waiting' ? 'Criar outro link' : 'Criar link'}</button>
  </section>;
}

const name = (options: readonly Choice[], value: unknown) => options.find(o => o.value === value)?.text ?? String(value ?? '');
type Fact = {label: string; value: React.ReactNode};
const yes = (value: unknown) => value ? 'Sim' : 'Não', facts = (rows: [string, unknown][]): Fact[] => rows.filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([label, v]) => ({label, value: String(v)}));
/** The answers of any kind, in words. */
export function RequestData({request}: {request: RequestDetail}) {
  const {data: d, details, kind} = request, who = (id: string) => request.names?.[id] ?? 'Funcionário';
  if (kind === 'GENERAL') return <p style={{whiteSpace: 'pre-wrap'}}>{d.description}</p>;
  if (kind === 'VACATION') return <Facts items={facts([['Início', day(d.startDate)], ['Fim', details.endDate && day(details.endDate)], ['Dias', d.days], ['Dias vendidos', d.sellDays || undefined], ['Faltas no período', d.absences], ['Adiantar 13º', yes(d.advance13)], ['Concorda em dividir', yes(d.splitConsent)], ['Folga semanal', weekdays[d.restDay]], ['Pagar até', details.payBy && day(details.payBy)],
    ['Período aquisitivo', details.period && `${day(details.period.from)} a ${day(details.period.to)}`]])}/>;
  if (kind === 'TERMINATION') return <><Facts items={facts([['Motivo', reasonNames[d.reason]], ['Último dia', day(d.date)], ['Aviso-prévio', ({worked: 'Trabalhado', paid: 'Indenizado', waived: 'Dispensado ou não se aplica', missed: 'Não cumprido'} as Record<string, string>)[d.notice]], ['Término do contrato', d.contractEnd && day(d.contractEnd)], ['Férias vencidas', `${d.overdueDays} dias`],
    ['Saldo do FGTS', d.fgtsBalanceCents && reais(d.fgtsBalanceCents)], ['Média de variáveis', d.averageCents && reais(d.averageCents)], ['Dependentes', d.dependents], ['Estabilidade ou impedimento', ({yes: 'Sim', no: 'Não', unknown: 'Não sabe'} as Record<string, string>)[d.impediment]]])}/><TerminationPreview preview={details.preview}/></>;
  if (kind === 'ABSENCE') return <Facts items={facts([['Motivo', leaveNames[d.leaveType]], ['Início', day(d.startDate)], ['Fim', day(d.endDate)], ['Dias', details.days]])}/>;
  if (kind === 'CHANGE') return <><Facts items={facts([['O que muda', changeNames[d.change]], ['A partir de', day(d.effectiveDate)], ['Novo salário', d.newSalaryCents && reais(d.newSalaryCents)]])}/><p style={{whiteSpace: 'pre-wrap', marginTop: 12}}>{d.details}</p></>;
  if (kind === 'ENTRIES') return <div className={s.table}><table><thead><tr><th scope="col">Funcionário</th><th scope="col">Lançamento</th><th scope="col" className={s.value}>Valor</th></tr></thead><tbody>{d.items.map((i: any, n: number) => <tr key={n}><td>{who(i.employeeId)}{i.note && <small>{i.note}</small>}</td><td>{entryNames[i.type]?.label}</td><td className={s.value}>{entryNames[i.type]?.unit === 'money' ? 'R$ ' : ''}{entryText(i.type, i.value)}{entryNames[i.type]?.unit === 'days' ? ' d' : entryNames[i.type]?.unit === 'hours' ? ' h' : ''}</td></tr>)}</tbody></table></div>;
  if (kind === 'TIMESHEET') return <><p className={s.muted}>Jornada de {minutesText(d.journeyMinutes)} · {d.workdays.map((n: number) => weekdays[n]!.slice(0, 3)).join(', ')} · origem: {d.source.format === 'MANUAL' ? 'digitado' : d.source.format === 'TABLE' ? 'planilha' : d.source.format}</p>
    <div className={s.table}><table><thead><tr><th scope="col">Funcionário</th><th scope="col">Trabalhado</th><th scope="col">Extra</th><th scope="col">Folga ou feriado</th><th scope="col">A menos</th><th scope="col">Faltas</th></tr></thead><tbody>{(details.people ?? []).map((p: any) => <tr key={p.employeeId}><td>{who(p.employeeId)}</td><td>{minutesText(p.workedMinutes)}</td><td>{minutesText(p.extraMinutes)}</td><td>{minutesText(p.restMinutes)}</td><td>{minutesText(p.shortMinutes)}</td><td>{p.absences}</td></tr>)}</tbody></table></div>
    {d.people.map((p: any) => <details key={p.employeeId}><summary>Marcações de {who(p.employeeId)}</summary><ul>{p.days.map((x: any) => <li key={x.date}>{day(x.date).slice(0, 5)}: {x.marks.join(' ') || ({ABSENCE: 'falta', JUSTIFIED: 'falta justificada', LEAVE: 'afastamento', OFF: 'folga'} as Record<string, string>)[x.note]}</li>)}</ul></details>)}</>;
  const p = d.person, c = d.contract, j = d.schedule, t = d.transport;
  return <>
    <Facts items={facts([['Tipo', d.mode === 'urgent' ? 'Urgente' : 'Completa'], ['Nome', p.name], ['Nome social', p.socialName], ['CPF', p.cpf], ['Nascimento', p.birthDate && day(p.birthDate)], ['Sexo', name(codes.sex, p.sex)], ['Raça ou cor', name(codes.race, p.race)], ['Escolaridade', name(codes.education, p.education)], ['Estado civil', name(codes.marital, p.maritalStatus)], ['Deficiência', name(codes.disability, p.disability)],
      ['Nacionalidade', name(codes.country, p.nationality)], ['Telefone', p.phone], ['E-mail', p.email], ['Endereço', [p.street, p.number, p.complement, p.district, p.zip, p.state].filter(Boolean).join(', ')]])}/>
    <h3>Contrato e jornada</h3>
    <Facts items={facts([['Início', c.startDate && day(c.startDate)], ['Cargo', c.role], ['CBO', c.cbo], ['Categoria', name(codes.category, c.category)], ['Salário', c.salaryCents && reais(c.salaryCents)], ['Pagamento', name(codes.salaryUnit, c.salaryUnit)], ['Contrato', name(codes.contract, c.type)], ['Término', c.endDate && day(c.endDate)], ['Experiência', c.experience && 'Sim'], ['Motivo do prazo', c.reason], ['Teletrabalho', c.remote && 'Sim'], ['Sindicato', c.union],
      ['Exame admissional', d.examDate && day(d.examDate)], ['Controle de horário', name(codes.regime, j.regime)], ['Horas por semana', j.weeklyHours], ['Jornada', name(codes.journey, j.kind)], ['Trabalho noturno', j.night && 'Sim'], ['Horário', j.description], ['Vale-transporte', t.wants === 'yes' ? `Sim, ${t.tickets ?? '?'} por dia de ${reais(t.fareCents)}` : t.wants === 'no' ? 'Não quer' : ''], ['Benefícios escolhidos', d.benefits.length || undefined]])}/>
    {p.dependents?.length > 0 && <><h3>Dependentes</h3><ul>{p.dependents.map((x: any, i: number) => <li key={i}>{x.name}, {name(codes.relation, x.relation).toLowerCase()}, {day(x.birthDate)}{x.incomeTax ? ', imposto de renda' : ''}{x.familyAllowance ? ', salário-família' : ''}</li>)}</ul></>}
  </>;
}
export function History({events}: {events: RequestDetail['events']}) {
  return <ol className={s.timeline}>{events.map((e, i) => <li key={i}><b>{statusNames[e.status] ?? e.status}</b> <small>{moment(e.createdAt)} · {e.fromClient ? 'empresa' : 'escritório'}</small>{e.message && <p>{e.message}</p>}</li>)}</ol>;
}
export function RequestFiles({documents, send}: {documents: RequestDetail['documents']; send: Send}) {
  const [open, show] = useState('');
  return documents.length ? <><h3>Documentos</h3><ul className={s.list}>{documents.map(d => <li key={d.id}><div><b>{attachmentNames[d.kind] ?? 'Documento'}</b><small>{d.fileName}</small></div><button type="button" className={s.secondary} aria-expanded={open === d.id} onClick={() => show(open === d.id ? '' : d.id)}>{open === d.id ? 'Fechar' : 'Ver'}</button></li>)}</ul>
    {open && <Preview key={open} path={`/documents/${open}/content`} send={send} title={documents.find(d => d.id === open)?.fileName ?? 'Documento'}/>}</> : null;
}
/** Follow a request: situation, answers, messages and history. */
export function RequestDialog({id, close}: {id: string; close: () => void}) {
  const {send, changed, start, version} = usePortal(), state = useLoad<RequestDetail>(send, '/requests/' + id, version), {busy, run, feedback} = useAction(), [text, setText] = useState(''), r = state.data;
  const edit = r?.canWrite && ['draft', 'information'].includes(r.status);
  return <DetailDialog title={r ? `${kindNames[r.kind]} · ${r.subject}` : 'Solicitação'} subtitle={r ? [r.code, r.company, r.competence && period(r.competence)].filter(Boolean).join(' · ') : ''} status={r ? statusNames[r.status] : undefined} close={close}
    actions={r && <>{edit && <button type="button" onClick={() => { close(); start({kind: r.kind, id: r.id}); }}>{r.status === 'draft' ? 'Continuar preenchendo' : 'Corrigir e reenviar'}</button>}
      {r.canWrite && ['draft', 'sent', 'information'].includes(r.status) && <button type="button" disabled={busy} onClick={() => { if (window.confirm('Cancelar esta solicitação?')) void run(async () => { await send(`/requests/${id}/cancel`, 'POST', {}); changed(); }); }}>Cancelar solicitação</button>}</>}>
    <div className={s.portal}><Loading of="a solicitação" {...state}>{r && <>
      <RequestData request={r}/>{r.data.justification && <><h3>Justificativa</h3><p>{r.data.justification}</p></>}
      <Checks list={r.checks}/><RequestFiles documents={r.documents} send={send}/>
      <h3>Histórico</h3><History events={r.events}/>
      {r.canWrite && !['draft', 'cancelled'].includes(r.status) && <><Area label="Mensagem ao escritório" max={2000} value={text} change={setText}/><div className={s.actions}><button type="button" className={s.primary} disabled={busy || text.trim().length < 2} onClick={() => void run(async () => { await send(`/requests/${id}/messages`, 'POST', {message: text.trim()}); setText(''); changed(); return 'Mensagem enviada.'; })}>Enviar mensagem</button></div></>}
      {feedback}</>}</Loading></div>
  </DetailDialog>;
}
