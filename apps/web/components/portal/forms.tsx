'use client';

import { useState } from 'react';
import { activityChoices } from '../../lib/choices';
import { benefitNames, changeNames, choices, codes, day, entryNames, leaveNames, minutesText, noticesFor, period, reais, reasonNames, sectorNames, weekdays, type Employee, type Kind } from '../../lib/portal';
import { monthDays, monthlyEntries, repeatEntries, type EntryLine, type Form, type PreviousEntries, type TimeDay } from '../../lib/portal-forms';
import { readUpload } from '../../lib/documents';
import { Picker } from '../picker';
import { DependentFields, incompleteDependents, PersonFields } from './person-fields';
import { Area, DateField, FilePick, Loading, Money, Select, Text, Toggle, useAction, useLoad, usePortal } from './ui';
import s from './portal.module.css';

export type FormProps = {form: Form; set: (update: (current: Form) => Form) => void; employees: Employee[]; details: Record<string, any>; disabled?: boolean};
const people = (list: Employee[]) => list.map(e => ({value: e.id, text: e.name, hint: e.code}));
/** Changes some answers and keeps the others. */
const put = (set: FormProps['set'], fields: Record<string, unknown>) => set(c => ({...c, data: {...c.data, ...fields}}));
const month = (value: string, change: (value: string) => void, disabled?: boolean) => <Text label="Competência" required type="month" value={value} change={change} disabled={disabled}/>;

function EmployeeField({form, set, employees, disabled, chosen}: FormProps & {chosen?: (person?: Employee) => Record<string, unknown>}) {
  const person = employees.find(e => e.id === form.employeeId);
  return <div className={s.wide}><Picker label="Funcionário" required options={people(employees)} placeholder="Digite o nome" value={form.employeeId} change={employeeId => set(c => ({...c, employeeId, data: {...c.data, ...chosen?.(employees.find(e => e.id === employeeId))}}))} disabled={disabled}/>
    {person && <p className={s.muted}>Admissão em {day(person.admission)} · salário {reais(person.salaryCents)}{person.leave ? ` · afastado(a) até ${day(person.leave.endsOn)}` : ''}</p>}</div>;
}
export function General({form, set, disabled}: FormProps) {
  const {company} = usePortal();
  return <div className={s.form}>
    <Select label="Setor" empty={null} options={company.sectors.map(value => ({value, text: sectorNames[value]}))} value={company.sectors.includes(form.sector as never) ? form.sector : company.sectors[0] ?? ''} change={sector => set(c => ({...c, sector}))} disabled={disabled}/>
    <Text label="Assunto" required value={form.data.subject} change={subject => put(set, {subject})} disabled={disabled}/>
    <Area label="Descrição" required rows={5} max={4000} value={form.data.description} change={description => put(set, {description})} disabled={disabled}/>
  </div>;
}
export function VacationForm(props: FormProps) {
  const {form, set, employees, details, disabled} = props, d = form.data, person = employees.find(e => e.id === form.employeeId), info = person?.vacation;
  return <>
    <div className={s.form}><EmployeeField {...props}/></div>
    {info && <p className={s.muted}>{info.days > 0 ? `${info.days} dias disponíveis${info.limit ? `, para usar até ${day(info.limit)}` : ''}.` : `Ainda não completou 12 meses. A primeira data possível é ${day(info.firstOn)}.`}{info.historyUnknown ? ' As férias anteriores ao ORBE podem não estar registradas; confirme abaixo o início do período.' : ''}</p>}
    <div className={s.form}>
      <DateField label="Início das férias" required value={d.startDate} change={startDate => put(set, {startDate})} disabled={disabled}/>
      <Text label="Dias de descanso" required numeric max={2} value={d.days} change={days => put(set, {days})} disabled={disabled}/>
      <Select label="Vender dias (abono)" empty={null} hint="Até um terço dos dias" options={Array.from({length: 11}, (_, n) => ({value: String(n), text: n ? `${n} ${n > 1 ? 'dias' : 'dia'}` : 'Não vender'}))} value={d.sellDays} change={sellDays => put(set, {sellDays})} disabled={disabled}/>
      <Text label="Faltas sem justificativa no período" numeric max={3} hint="Acima de 5, reduzem os dias" value={d.absences} change={absences => put(set, {absences})} disabled={disabled}/>
      <Select label="Folga semanal" empty={null} options={weekdays.map((text, value) => ({value: String(value), text}))} value={d.restDay} change={restDay => put(set, {restDay})} disabled={disabled}/>
      <DateField label="Início do período aquisitivo" hint="Só se for diferente do sugerido" value={d.periodStart} change={periodStart => put(set, {periodStart})} disabled={disabled}/>
      <div className={s.toggles}>
        <Toggle label="Adiantar metade do 13º" value={d.advance13} change={advance13 => put(set, {advance13})} disabled={disabled}/>
        <Toggle label="O funcionário concorda em dividir as férias" hint="Necessário quando não tira tudo de uma vez" value={d.splitConsent} change={splitConsent => put(set, {splitConsent})} disabled={disabled}/>
      </div>
    </div>
    {details.endDate && <p><b>Descanso até {day(details.endDate)}</b>{details.payBy ? `, com pagamento até ${day(details.payBy)}` : ''}.</p>}
  </>;
}
export function TerminationForm(props: FormProps) {
  const {form, set, employees, details, disabled} = props, d = form.data, open = employees.find(e => e.id === form.employeeId)?.vacation.days ?? 0, term = d.reason.startsWith('TERM_'), notices = noticesFor(d.reason);
  return <>
    <div className={s.form}><EmployeeField {...props} chosen={person => ({overdueDays: String(person?.vacation.days ?? 0)})}/>
      <Select label="Motivo" required options={choices(reasonNames)} value={d.reason} change={reason => { const options = noticesFor(reason); put(set, {reason, notice: options.some(o => o.value === d.notice) ? d.notice : options.length === 1 ? options[0]!.value : ''}); }} disabled={disabled}/>
      <DateField label="Último dia de trabalho" required value={d.date} change={date => put(set, {date})} disabled={disabled}/>
      <Select label="Aviso-prévio" required options={d.reason ? notices : []} value={d.notice} change={notice => put(set, {notice})} disabled={disabled || !d.reason || notices.length === 1}/>
      {term && <DateField label="Término previsto no contrato" required value={d.contractEnd} change={contractEnd => put(set, {contractEnd})} disabled={disabled}/>}
      <Text label="Férias vencidas não tiradas (dias)" numeric max={2} hint={open ? `O cadastro mostra ${open} dias. Corrija se já foram tiradas` : undefined} value={d.overdueDays} change={overdueDays => put(set, {overdueDays})} disabled={disabled}/>
      <Money label="Média de horas extras e comissões" hint="Dos últimos 12 meses, se houver" value={d.averageCents} change={averageCents => put(set, {averageCents})} disabled={disabled}/>
      <Money label="Saldo do FGTS para fins rescisórios" hint="Está no extrato do FGTS. Sem ele, a multa não é calculada" value={d.fgtsBalanceCents} change={fgtsBalanceCents => put(set, {fgtsBalanceCents})} disabled={disabled}/>
      <Text label="Dependentes no imposto de renda" numeric max={2} value={d.dependents} change={dependents => put(set, {dependents})} disabled={disabled}/>
      <Select label="Há estabilidade ou impedimento?" wide empty={null} hint="Gestação, acidente de trabalho, CIPA, dirigente sindical, afastamento. Não descreva motivos de saúde." options={choices({unknown: 'Não sei', no: 'Não', yes: 'Sim'})} value={d.impediment} change={impediment => put(set, {impediment})} disabled={disabled}/>
    </div>
    <TerminationPreview preview={details.preview}/>
  </>;
}
export function TerminationPreview({preview}: {preview?: Record<string, any>}) {
  if (!preview) return null;
  return <section aria-label="Prévia da rescisão"><h3>Prévia dos valores <span className={s.tag} data-tone="wait">Estimativa</span></h3>
    <div className={s.table}><table><thead><tr><th scope="col">Verba</th><th scope="col" className={s.value}>Valor</th></tr></thead>
      <tbody>{preview.lines.map((l: any, i: number) => <tr key={l.code + i}><td>{l.label}{l.detail && <small>{l.detail}</small>}</td><td className={s.value} data-minus={l.kind === 'deduction' || undefined}>{l.kind === 'deduction' ? '− ' : ''}{reais(l.amountCents)}</td></tr>)}</tbody>
      <tfoot><tr><th scope="row">Total bruto</th><td className={s.value}>{reais(preview.grossCents)}</td></tr>{preview.netCents !== null && preview.netCents !== undefined && <tr><th scope="row">Líquido estimado</th><td className={s.value}>{reais(preview.netCents)}</td></tr>}</tfoot></table></div>
    <p className={s.muted}>{preview.fgtsFineCents ? `Multa do FGTS, paga em guia própria: ${reais(preview.fgtsFineCents)}. ` : ''}{preview.payBy ? `Pagar até ${day(preview.payBy)}. ` : ''}{preview.noticeDays ? `Aviso de ${preview.noticeDays} dias. ` : ''}O valor final depende do cálculo e da aprovação do escritório.</p>
    {preview.missing?.length > 0 && <><p className={s.muted}>Não entrou no cálculo:</p><ul className={s.muted}>{preview.missing.map((text: string) => <li key={text}>{text}</li>)}</ul></>}
  </section>;
}
export function AbsenceForm(props: FormProps) {
  const {form, set, disabled} = props, d = form.data;
  return <div className={s.form}><EmployeeField {...props}/>
    <Select label="Motivo" required options={choices(leaveNames).filter(o => o.value !== 'VACATION')} value={d.leaveType} change={leaveType => put(set, {leaveType})} disabled={disabled} hint="Não informe o diagnóstico"/>
    <DateField label="Início" required value={d.startDate} change={startDate => put(set, {startDate})} disabled={disabled}/>
    <DateField label="Fim" required value={d.endDate} change={endDate => put(set, {endDate})} disabled={disabled}/>
  </div>;
}
export function ChangeForm(props: FormProps) {
  const {form, set, disabled} = props, d = form.data;
  return <div className={s.form}><EmployeeField {...props}/>
    <Select label="O que muda" required options={choices(changeNames)} value={d.change} change={change => put(set, {change})} disabled={disabled}/>
    <DateField label={d.change === 'EXPERIENCE' ? 'Novo término da experiência' : 'A partir de'} required value={d.effectiveDate} change={effectiveDate => put(set, {effectiveDate})} disabled={disabled}/>
    {d.change === 'SALARY' && <Money label="Novo salário" required value={d.newSalaryCents} change={newSalaryCents => put(set, {newSalaryCents})} disabled={disabled}/>}
    <Area label="Descreva a alteração" required value={d.details} change={text => put(set, {details: text})} disabled={disabled}/>
  </div>;
}
const units = {hours: 'Horas (2:30)', days: 'Dias', money: 'Valor (R$)'};
function PreviousMonth({form, set}: Pick<FormProps, 'form' | 'set'>) {
  const {company, send} = usePortal(), {busy, run, feedback} = useAction(), [found, setFound] = useState<PreviousEntries & {asked: string} | null>(null), [types, setTypes] = useState<string[]>([]);
  const open = found?.asked === form.competence ? found : null, counts = Object.entries((open?.items ?? []).reduce<Record<string, number>>((all, i) => ({...all, [i.type]: (all[i.type] ?? 0) + 1}), {}));
  const load = () => void run(async () => {
    const asked = form.competence, data = await send<PreviousEntries>(`/companies/${company.id}/previous-entries?competence=${asked}`);
    if (!data.items.length) { setFound(null); return `Não há lançamentos de ${period(data.competence)} para repetir.`; }
    setTypes(monthlyEntries.filter(type => data.items.some(i => i.type === type))); setFound({...data, asked});
  });
  const copy = () => void run(async () => {
    const {lines, added} = repeatEntries(form.data.items, open!.items, types);
    put(set, {items: lines}); setFound(null);
    return added ? `${added === 1 ? '1 lançamento copiado' : `${added} lançamentos copiados`}. Confira os valores antes de enviar.` : 'Esses lançamentos já estavam na lista.';
  });
  return <><div className={s.actions}><button type="button" className={s.secondary} disabled={busy || !form.competence} aria-expanded={!!open} onClick={() => open ? setFound(null) : load()}>Repetir mês anterior</button></div>
    {open && <div className={s.sign} style={{marginTop: 10}} role="group" aria-label={'Lançamentos de ' + period(open.competence)}><b>O que repetir de {period(open.competence)}?</b>
      <div className={s.toggles}>{counts.map(([type, count]) => <Toggle key={type} label={entryNames[type]?.label ?? type} hint={count === 1 ? '1 lançamento' : `${count} lançamentos`} value={types.includes(type)} change={on => setTypes(on ? [...types, type] : types.filter(t => t !== type))}/>)}</div>
      <p className={s.muted}>Confira o que muda de um mês para o outro, como a última parcela de um empréstimo. As observações não são copiadas.{open.left > 0 && ` ${open.left === 1 ? '1 lançamento ficou' : `${open.left} lançamentos ficaram`} de fora porque a pessoa não está mais ativa.`}</p>
      <div className={s.actions}><button type="button" className={s.primary} disabled={busy || !types.length} onClick={copy}>Copiar para este mês</button><button type="button" className={s.secondary} onClick={() => setFound(null)}>Cancelar</button></div></div>}{feedback}</>;
}
export function EntriesForm({form, set, employees, disabled}: FormProps) {
  const items = form.data.items as EntryLine[], change = (index: number, fields: Partial<EntryLine>) => set(c => ({...c, data: {...c.data, items: c.data.items.map((item: EntryLine, i: number) => i === index ? {...item, ...fields} : item)}}));
  const last = items.at(-1);
  return <>
    <div className={s.form}>{month(form.competence, competence => set(c => ({...c, competence})), disabled)}</div>
    {!disabled && <PreviousMonth form={form} set={set}/>}
    <h3>Lançamentos</h3>
    <div className={s.grid}>{items.map((item, i) => <div key={i} className={s.entry} role="group" aria-label={`Lançamento ${i + 1}`}>
      <Picker label="Funcionário" options={people(employees)} placeholder="Nome" value={item.employeeId} change={employeeId => change(i, {employeeId})} disabled={disabled}/>
      <Select label="Lançamento" options={Object.entries(entryNames).map(([value, {label}]) => ({value, text: label}))} value={item.type} change={type => change(i, {type, text: entryNames[type]?.unit === entryNames[item.type]?.unit ? item.text : ''})} disabled={disabled}/>
      <Text label={item.type ? units[entryNames[item.type]!.unit] : 'Valor'} max={14} value={item.text} change={text => change(i, {text})} disabled={disabled || !item.type}/>
      <Text label="Observação" max={300} value={item.note} change={note => change(i, {note})} disabled={disabled}/>
      {!disabled && <button type="button" className={s.danger} aria-label={`Retirar lançamento ${i + 1}`} disabled={items.length === 1} onClick={() => put(set, {items: items.filter((_, at) => at !== i)})}>Retirar</button>}
    </div>)}</div>
    {!disabled && <div className={s.actions}><button type="button" className={s.secondary} onClick={() => put(set, {items: [...items, {employeeId: '', type: last?.type ?? '', text: '', note: ''}]})}>Incluir linha</button>
      <button type="button" className={s.secondary} disabled={!last?.type} onClick={() => { const have = new Set(items.filter(i => i.type === last!.type).map(i => i.employeeId)); put(set, {items: [...items.filter(i => i.employeeId || i.text), ...employees.filter(e => !have.has(e.id)).map(e => ({employeeId: e.id, type: last!.type, text: last!.text, note: ''}))]}); }}>Repetir para todos</button></div>}
  </>;
}

type Benefit = {id: string; kind: string; name: string; amountCents: string | null; discountBps: number | null; active?: boolean};
export const admissionSteps = ['Pessoa', 'Contrato', 'Jornada', 'Benefícios', 'Dependentes', 'Documentos'];
export function AdmissionForm({form, set, disabled, step}: FormProps & {step: number}) {
  const {company, send} = usePortal(), d = form.data, c = d.contract, j = d.schedule, t = d.transport, benefits = useLoad<Benefit[]>(send, `/companies/${company.id}/benefits`);
  const part = (name: string) => (fields: Record<string, unknown>) => set(x => ({...x, data: {...x.data, [name]: {...x.data[name], ...fields}}})), contract = part('contract'), schedule = part('schedule'), transport = part('transport'), off = {disabled};
  const urgent = d.mode === 'urgent', missing = incompleteDependents(d.person);
  if (step === 0) return <>
    <div className={s.pills} role="group" aria-label="Tipo de admissão" style={{marginBottom: 14}}>
      <button type="button" aria-pressed={!urgent} disabled={disabled} onClick={() => put(set, {mode: 'full'})}>Completa</button><button type="button" aria-pressed={urgent} disabled={disabled} onClick={() => put(set, {mode: 'urgent'})}>Urgente</button></div>
    {urgent && <p className={s.muted}>Só o mínimo para registrar antes do início. O restante precisa ser completado até o dia 15 do mês seguinte.</p>}
    <PersonFields value={d.person} change={person => put(set, {person})} short={urgent} disabled={disabled}/></>;
  if (step === 1) return <div className={s.form}>
    <DateField label="Data de início" required value={c.startDate ?? ''} change={startDate => contract({startDate})} {...off}/>
    <Text label="Cargo" required max={120} value={c.role ?? ''} change={role => contract({role})} {...off}/>
    <Text label="CBO" required numeric max={6} hint="6 dígitos. Se não souber, pergunte ao escritório" value={c.cbo ?? ''} change={cbo => contract({cbo: cbo.replace(/\D/g, '')})} {...off}/>
    <Select label="Categoria" required options={codes.category} value={c.category ?? ''} change={category => contract({category})} {...off}/>
    <Money label="Salário" required value={c.salaryCents ?? ''} change={salaryCents => contract({salaryCents})} {...off}/>
    <Select label="Forma de pagamento" required options={codes.salaryUnit} value={c.salaryUnit ?? ''} change={salaryUnit => contract({salaryUnit})} {...off}/>
    <Select label="Tipo de contrato" required options={codes.contract} value={c.type ?? ''} change={type => contract({type, ...(type === '2' ? {} : {experience: false, endDate: ''})})} {...off}/>
    {c.type === '2' && <><DateField label="Data de término" required value={c.endDate ?? ''} change={endDate => contract({endDate})} {...off}/>
      <Text label="Motivo do prazo" max={300} value={c.reason ?? ''} change={reason => contract({reason})} {...off}/></>}
    <Text label="CNPJ do sindicato" numeric max={20} hint="O escritório pode informar" value={c.union ?? ''} change={union => contract({union})} {...off}/>
    <DateField label="Data do exame admissional" value={d.examDate ?? ''} change={examDate => put(set, {examDate})} {...off}/>
    <div className={s.toggles}>
      {c.type === '2' && <><Toggle label="É contrato de experiência" hint="Até 90 dias" value={!!c.experience} change={experience => contract({experience, ...(experience && !c.reason ? {reason: 'Contrato de experiência'} : {})})} {...off}/>
        <Toggle label="Permite encerrar antes, com aviso" value={!!c.earlyClause} change={earlyClause => contract({earlyClause})} {...off}/></>}
      <Toggle label="Teletrabalho" value={!!c.remote} change={remote => contract({remote})} {...off}/></div>
  </div>;
  if (step === 2) return <div className={s.form}>
    <Select label="Controle de horário" options={codes.regime} value={j.regime ?? ''} change={regime => schedule({regime})} {...off}/>
    <Text label="Horas por semana" max={6} value={j.weeklyHours ?? ''} change={weeklyHours => schedule({weeklyHours})} {...off}/>
    <Select label="Tipo de jornada" options={codes.journey} value={j.kind ?? ''} change={kind => schedule({kind})} {...off}/>
    <Select label="Tempo parcial" options={codes.partTime} value={j.partTime ?? ''} change={partTime => schedule({partTime})} {...off}/>
    <Area label="Horário" hint="Exemplo: segunda a sexta, 8h às 17h48, com 1h de almoço" max={500} rows={2} value={j.description ?? ''} change={description => schedule({description})} {...off}/>
    <div className={s.toggles}><Toggle label="Trabalha entre 22h e 5h" value={!!j.night} change={night => schedule({night})} {...off}/></div>
  </div>;
  if (step === 3) return <>
    <div className={s.form}>
      <Select label="Vale-transporte" hint="A pessoa declara se quer ou não" options={choices({yes: 'Quer receber', no: 'Não quer'})} value={t.wants ?? ''} change={wants => transport({wants})} {...off}/>
      {t.wants === 'yes' && <><Text label="Passagens por dia" numeric max={2} value={t.tickets ?? ''} change={tickets => transport({tickets: tickets.replace(/\D/g, '')})} {...off}/>
        <Money label="Valor da passagem" value={t.fareCents ?? ''} change={fareCents => transport({fareCents})} {...off}/>
        <Text label="Linhas ou trajeto" max={300} value={t.route ?? ''} change={route => transport({route})} {...off}/></>}
    </div>
    <h3>Benefícios da empresa</h3>
    <Loading of="os benefícios" {...benefits}>{benefits.data?.filter(b => b.active !== false).map(b => <Toggle key={b.id} label={b.name} hint={[benefitNames[b.kind], b.amountCents && reais(b.amountCents), b.discountBps ? `desconto de ${String(b.discountBps / 100).replace('.', ',')}% do salário` : ''].filter(Boolean).join(' · ')}
      value={d.benefits.includes(b.id)} change={on => put(set, {benefits: on ? [...d.benefits, b.id] : d.benefits.filter((id: string) => id !== b.id)})} {...off}/>)}
      {!benefits.data?.length && <p className={s.muted}>Nenhum benefício cadastrado para esta empresa. O escritório pode incluir.</p>}</Loading></>;
  return <><DependentFields value={d.person} change={person => put(set, {person})} disabled={disabled}/>{missing > 0 && <p className={s.muted}>{missing === 1 ? 'Um dependente está incompleto' : `${missing} dependentes estão incompletos`} e não será enviado sem nome, nascimento e parentesco.</p>}</>;
}

type Mapping = {headerRow: number; person: number; personKind: string; date: number; dateOrder: string; marks: number[]};
type TimeResult = {format: string; columns: {header: string[]; sample: string[][]; mapping: Mapping | null; saved: boolean} | null; people: {employeeId: string; name: string; days: {date: string; marks: string[]}[]}[]; unknown: {label: string; days: number}[]; notes: string[]};
const dayNotes = choices({ABSENCE: 'Falta', JUSTIFIED: 'Falta justificada', LEAVE: 'Afastamento', OFF: 'Folga'});
export function TimesheetForm({form, set, employees, details, disabled}: FormProps) {
  const {company, send} = usePortal(), {busy, run, feedback} = useAction(), [read, setRead] = useState<{documentId: string; name: string; result: TimeResult} | null>(null), [map, setMap] = useState<Mapping | null>(null), [who, setWho] = useState('');
  const d = form.data, list = d.people as {employeeId: string; days: TimeDay[]}[], person = list.find(p => p.employeeId === who) ?? list[0], names = new Map(employees.map(e => [e.id, e.name])), base = `/companies/${company.id}`;
  async function open(documentId: string, name: string, mapping?: Mapping) {
    const result = await send<TimeResult>(base + '/time-file', 'POST', {documentId, competence: form.competence, ...(mapping ? {mapping} : {})});
    setRead({documentId, name, result}); setMap(result.columns?.mapping ?? mapping ?? null);
    if (result.people.length) set(c => ({...c, data: {...c.data, source: {documentId, format: result.format}, people: result.people.map(p => ({employeeId: p.employeeId, days: monthDays(c.competence, p.days)}))}}));
    return result.people.length ? `${result.people.length} ${result.people.length === 1 ? 'funcionário lido' : 'funcionários lidos'}. Confira os horários antes de enviar.` : '';
  }
  const edit = (index: number, fields: Partial<TimeDay>) => set(c => ({...c, data: {...c.data, people: c.data.people.map((p: typeof list[number]) => p.employeeId === person!.employeeId ? {...p, days: p.days.map((x, i) => i === index ? {...x, ...fields} : x)} : p)}}));
  const columns = read?.result.columns, options = columns?.header.map((title, value) => ({value: String(value), text: title || `Coluna ${value + 1}`})) ?? [], totals = (details.people as Record<string, any>[] | undefined)?.find(p => p.employeeId === person?.employeeId);
  const draft: Mapping = map ?? {headerRow: 0, person: 0, personKind: 'name', date: 1, dateOrder: 'dmy', marks: []};
  return <>
    <div className={s.form}>
      {month(form.competence, competence => set(c => ({...c, competence, data: {...c.data, people: c.data.people.map((p: typeof list[number]) => ({...p, days: monthDays(competence)}))}})), disabled || list.length > 0)}
      <Text label="Jornada por dia" required max={5} hint="Horas de trabalho, sem o intervalo" value={d.journey} change={journey => put(set, {journey})} disabled={disabled}/>
      <fieldset className={s.toggles}><legend>Dias de trabalho</legend>{weekdays.map((name, n) => <label key={n} className={s.toggle}><input type="checkbox" checked={d.workdays.includes(n)} disabled={disabled} onChange={e => put(set, {workdays: e.target.checked ? [...d.workdays, n].sort() : d.workdays.filter((x: number) => x !== n)})}/><span>{name.slice(0, 3)}</span></label>)}</fieldset>
    </div>
    {!disabled && <><div className={s.actions}>
      <FilePick primary label="Importar arquivo de ponto" accept=".txt,.afd,.aej,.csv,.xlsx" disabled={busy || !form.competence} pick={files => void run(async () => { const file = files[0]!, sent = await send<{id: string}>(base + '/attachments', 'POST', {...await readUpload(file), sector: 'PAYROLL'}); return open(sent.id, file.name); })}/>
      <Picker label="Ou digite para" placeholder="Nome do funcionário" options={people(employees.filter(e => !list.some(p => p.employeeId === e.id)))} value="" disabled={!form.competence} change={id => { if (!names.has(id)) return; set(c => ({...c, data: {...c.data, people: [...c.data.people, {employeeId: id, days: monthDays(c.competence)}]}})); setWho(id); }}/>
    </div><p className={s.muted}>Aceita o arquivo do relógio de ponto (AFD ou AEJ) e planilhas CSV ou XLSX.</p></>}
    {busy && <p role="status" className={s.muted}>Lendo o arquivo…</p>}{feedback}
    {columns && !disabled && <section className={s.panel} aria-label="Colunas da planilha"><h3 style={{marginTop: 0}}>O que é cada coluna de {read!.name}?</h3>
      <p className={s.muted}>{columns.saved ? 'Este modelo já foi confirmado antes. Mude só se algo estiver errado.' : 'Confirme uma vez. O modelo fica salvo para as próximas planilhas iguais.'}</p>
      <div className={s.table}><table><thead><tr>{columns.header.map((title, i) => <th key={i} scope="col">{title || `Coluna ${i + 1}`}</th>)}</tr></thead><tbody>{columns.sample.map((row, i) => <tr key={i}>{columns.header.map((_, n) => <td key={n}>{row[n]}</td>)}</tr>)}</tbody></table></div>
      <div className={s.form}>
        <Select label="Funcionário" empty={null} options={options} value={String(draft.person)} change={v => setMap({...draft, person: Number(v)})}/>
        <Select label="Identificado por" empty={null} options={choices({name: 'Nome', code: 'Matrícula', cpf: 'CPF'})} value={draft.personKind} change={personKind => setMap({...draft, personKind})}/>
        <Select label="Data" empty={null} options={options} value={String(draft.date)} change={v => setMap({...draft, date: Number(v)})}/>
        <Select label="Formato da data" empty={null} options={choices({dmy: 'Dia/mês/ano', mdy: 'Mês/dia/ano', ymd: 'Ano-mês-dia'})} value={draft.dateOrder} change={dateOrder => setMap({...draft, dateOrder})}/>
        <fieldset className={s.toggles}><legend>Colunas com horários, na ordem do dia</legend>{options.map(o => <label key={o.value} className={s.toggle}><input type="checkbox" checked={draft.marks.includes(Number(o.value))} onChange={e => setMap({...draft, marks: e.target.checked ? [...draft.marks, Number(o.value)].sort((a, b) => a - b) : draft.marks.filter(m => m !== Number(o.value))})}/><span>{o.text}</span></label>)}</fieldset>
      </div>
      <div className={s.actions}><button type="button" className={s.primary} disabled={busy || !draft.marks.length} onClick={() => void run(() => open(read!.documentId, read!.name, draft))}>Confirmar e ler horários</button>
        <button type="button" className={s.secondary} disabled={busy} onClick={() => void run(async () => { const {mapping} = await send<{mapping: Mapping}>(base + '/time-file/suggestion', 'POST', {documentId: read!.documentId, competence: form.competence}); setMap(mapping); return 'Sugestão preenchida. Confira as colunas antes de confirmar.'; })}>Sugerir com IA</button></div>
    </section>}
    {read && <>{read.result.notes.map(note => <p key={note} className={s.muted}>{note}</p>)}{read.result.unknown.length > 0 && <p className={s.muted}>Não encontrados entre os ativos: {read.result.unknown.map(u => `${u.label} (${u.days} ${u.days === 1 ? 'dia' : 'dias'})`).join(', ')}.</p>}</>}
    {person && <section aria-label="Horários"><h3>Horários</h3>
      <div className={s.bar}><label>Funcionário<select value={person.employeeId} onChange={e => setWho(e.target.value)}>{list.map(p => <option key={p.employeeId} value={p.employeeId}>{names.get(p.employeeId) ?? 'Funcionário'}</option>)}</select></label>
        {!disabled && <button type="button" className={s.danger} onClick={() => put(set, {people: list.filter(p => p !== person)})}>Retirar</button>}</div>
      {totals && <p><b>{minutesText(totals.workedMinutes)}</b> trabalhadas · {minutesText(totals.extraMinutes)} extras · {minutesText(totals.restMinutes)} em folga ou feriado · {minutesText(totals.shortMinutes)} a menos · {totals.absences} {totals.absences === 1 ? 'falta' : 'faltas'}</p>}
      <div className={s.table}><table><thead><tr><th scope="col">Dia</th><th scope="col">Entradas e saídas</th><th scope="col">Situação</th></tr></thead><tbody>{person.days.map((x, i) => { const at = new Date(x.date + 'T00:00:00Z').getUTCDay(), title = `${x.date.slice(8)}/${x.date.slice(5, 7)}`; return <tr key={x.date}>
        <th scope="row">{title}<small>{weekdays[at]!.slice(0, 3)}</small></th>
        <td className={s.cell}><input aria-label={`Horários de ${title}`} placeholder={d.workdays.includes(at) ? '08:00 12:00 13:00 17:00' : ''} value={x.text} maxLength={90} disabled={disabled} onChange={e => edit(i, {text: e.target.value})}/></td>
        <td className={s.cell}><select aria-label={`Situação de ${title}`} value={x.note} disabled={disabled} onChange={e => edit(i, {note: e.target.value})}><option value="">Normal</option>{dayNotes.map(o => <option key={o.value} value={o.value}>{o.text}</option>)}</select></td></tr>; })}</tbody></table></div>
    </section>}
  </>;
}
export const forms: Partial<Record<Kind, (props: FormProps) => React.ReactNode>> = {GENERAL: General, VACATION: VacationForm, TERMINATION: TerminationForm, ENTRIES: EntriesForm, TIMESHEET: TimesheetForm, ABSENCE: AbsenceForm, CHANGE: ChangeForm};
