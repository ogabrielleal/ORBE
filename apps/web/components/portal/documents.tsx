'use client';

import { useEffect, useMemo, useState } from 'react';
import { answerNames, day, directionNames, fileKinds, folders, inFolder, kindLabel, moment, needNames, period, reais, sectorNames, uploadKinds, type Folder, type Note, type PortalFile, type Sector } from '../../lib/portal';
import { readUpload } from '../../lib/documents';
import { thisMonth } from '../../lib/dates';
import { Icon } from '../icon';
import { DetailDialog, Facts } from '../detail-dialog';
import { RecordTable } from '../record-list';
import { FilePick, Loading, Preview, Select, Text, useAction, useLoad, usePortal } from './ui';
import s from './portal.module.css';

function Tree({nodes, current, pick}: {nodes: Folder[]; current: string; pick: (key: string) => void}) {
  return <ul className={s.tree}>{nodes.map(node => { const open = current === node.key || current.startsWith(node.key + '/'); return <li key={node.key}><button type="button" aria-current={current === node.key ? 'true' : undefined} aria-expanded={node.folders.length ? open : undefined} onClick={() => pick(current === node.key ? node.key.slice(0, node.key.lastIndexOf('/')) : node.key)}><Icon name="folder" size={16}/>{node.label}<small>{node.count}</small></button>{open && node.folders.length > 0 && <Tree nodes={node.folders} current={current} pick={pick}/>}</li>; })}</ul>;
}
type Added = {id: string; duplicate: boolean; title: string; kind: string; direction: string | null; warning: string | null};
const summary = (list: Added[]) => list.map(f => `${f.title}: ${f.duplicate ? 'já estava no portal' : 'guardado em ' + kindLabel(f)}${f.warning ? `. ${f.warning}` : ''}`).join('\n');

type Zip = {added: number; duplicates: number; ignored: number; directions: Record<string, number>; warnings: {name: string; text: string}[]; failed: {name: string; text: string}[]};
const some = (title: string, list: Zip['failed']) => list.length ? [title, ...list.slice(0, 10).map(f => `${f.name}: ${f.text}`), ...(list.length > 10 ? [`E mais ${list.length - 10}.`] : [])] : [];
/** What happened to the notes of a ZIP, in a few lines. */
const zipSummary = (name: string, z: Zip) => [
  `${name}: ${z.added === 1 ? '1 nota guardada' : `${z.added} notas guardadas`}${z.added ? ' (' + Object.entries(z.directions).map(([key, count]) => `${directionNames[key] ?? 'Conferir'} ${count}`).join(' · ') + ')' : ''}.`,
  ...(z.duplicates ? [z.duplicates === 1 ? '1 já estava no portal.' : `${z.duplicates} já estavam no portal.`] : []), ...(z.ignored ? [z.ignored === 1 ? '1 arquivo que não é XML ficou de fora.' : `${z.ignored} arquivos que não são XML ficaram de fora.`] : []),
  ...some('Para conferir:', z.warnings), ...some('Não entraram:', z.failed)].join('\n');

/** Folders on the left, files in the middle and the chosen file at the side. */
export function DocumentsView({chosen, choose}: {chosen: string; choose: (id: string) => void}) {
  const {company, send, version, changed} = usePortal(), [year, setYear] = useState(''), [folder, setFolder] = useState(''), [query, setQuery] = useState(''), [sending, setSending] = useState(false);
  const state = useLoad<PortalFile[]>(send, `/companies/${company.id}/files${year ? '?year=' + year : ''}`, version), files = useMemo(() => state.data ?? [], [state.data]), tree = useMemo(() => folders(files), [files]), file = files.find(f => f.id === chosen), now = Number(thisMonth().slice(0, 4));
  const wanted = query.trim().toLowerCase(), shown = files.filter(f => inFolder(f, folder) && (!wanted || (f.title + ' ' + f.fileName + ' ' + kindLabel(f)).toLowerCase().includes(wanted)));
  return <section className={s.panel} aria-labelledby="files-title"><div className={s.panelHead}><div><h2 id="files-title">Documentos</h2><span className={s.muted}>Organizados por setor, competência e tipo</span></div>
      {company.canWrite && <button type="button" className={s.primary} aria-expanded={sending} onClick={() => setSending(!sending)}><Icon name="upload" size={17}/>Enviar documento</button>}</div>
    {sending && <Upload done={() => changed()}/>}
    <div className={s.bar}><label>Ano<select value={year} onChange={e => { setYear(e.target.value); setFolder(''); }}><option value="">Todos</option>{Array.from({length: 6}, (_, i) => String(now + 1 - i)).map(y => <option key={y}>{y}</option>)}</select></label>
      <label className={s.fill}>Buscar<input type="search" placeholder="Nome ou tipo" value={query} onChange={e => setQuery(e.target.value)}/></label></div>
    <Loading of="os documentos" {...state}>{!files.length ? <p className={s.muted}>Nenhum documento por aqui ainda.</p> : <div className={s.files} data-open={file ? '' : undefined}>
      <nav aria-label="Pastas"><Tree nodes={tree} current={folder} pick={setFolder}/></nav>
      <ul className={s.fileList} aria-label="Arquivos">{shown.slice(0, 200).map(f => <li key={f.id}><button type="button" aria-current={f.id === chosen ? 'true' : undefined} onClick={() => choose(f.id === chosen ? '' : f.id)}><span data-new={!f.viewed && f.origin !== 'client' ? '' : undefined}/><div>{f.title}<small>{[kindLabel(f), period(f.competence) !== '—' && period(f.competence), f.dueOn && `vence ${day(f.dueOn)}`].filter(Boolean).join(' · ')}</small></div>{f.needs !== 'none' && !f.done && <span className={s.tag} data-tone="wait">{needNames[f.needs]}</span>}{f.done && <span className={s.tag}>{answerNames[f.done.action]}</span>}</button></li>)}
        {!shown.length && <li className={s.muted}>Nada encontrado nesta pasta.</li>}{shown.length > 200 && <li className={s.muted}>Mostrando 200 de {shown.length}. Escolha uma pasta ou use a busca.</li>}</ul>
      {file && <FileSide key={file.id} file={file} close={() => choose('')}/>}
    </div>}</Loading></section>;
}
function FileSide({file, close}: {file: PortalFile; close: () => void}) {
  const {send} = usePortal();
  return <aside className={s.side} aria-label={file.title}><div className={s.sideHead}><div><b>{file.title}</b><div className={s.muted}>{[sectorNames[file.sector], kindLabel(file), file.competence && period(file.competence)].filter(Boolean).join(' · ')}</div></div><button type="button" className={s.secondary} aria-label="Fechar documento" onClick={close}><Icon name="close" size={16}/></button></div>
    {file.warning && <p className={s.muted}>{file.warning}</p>}<Answer file={file}/><Preview path={`/files/${file.id}/content`} send={send} title={file.title}/></aside>;
}
/** Reading, approval and simple electronic acceptance. The answer keeps who, when and the fingerprint of the file. */
function Answer({file}: {file: PortalFile}) {
  const {send, changed, company} = usePortal(), {busy, run, feedback} = useAction(), [name, setName] = useState(''), [note, setNote] = useState(''), [contest, setContest] = useState(false);
  if (file.done) return <p className={s.success}>{answerNames[file.done.action]}{file.done.by ? ` por ${file.done.by}` : ''} em {moment(file.done.at)}.</p>;
  if (file.needs === 'none' || !company.canWrite) return null;
  const act = (body: Record<string, string>, text: string) => void run(async () => { await send(`/files/${file.id}/actions`, 'POST', body); changed(); return text; });
  return <div className={s.sign}><b>{needNames[file.needs]}{file.dueOn ? ` até ${day(file.dueOn)}` : ''}</b>
    {file.needs === 'sign' && <><Text label="Seu nome completo" required value={name} change={setName}/><p className={s.muted} style={{marginTop: 8}}>Ao assinar, ficam registrados seu usuário, a data e a versão exata do arquivo. É um aceite eletrônico simples, sem certificado digital.</p></>}
    {contest && <Text label="O que precisa ser corrigido?" required max={1000} value={note} change={setNote}/>}
    <div className={s.actions}>{file.needs === 'read' && <button type="button" className={s.primary} disabled={busy} onClick={() => act({action: 'read'}, 'Leitura confirmada.')}>Confirmar leitura</button>}
      {file.needs === 'approve' && !contest && <button type="button" className={s.primary} disabled={busy} onClick={() => act({action: 'approved'}, 'Aprovado.')}>Aprovar</button>}
      {file.needs === 'sign' && !contest && <button type="button" className={s.primary} disabled={busy || name.trim().length < 5} onClick={() => act({action: 'signed', signer: name.trim()}, 'Assinado.')}>Assinar</button>}
      {file.needs !== 'read' && (contest ? <><button type="button" className={s.primary} disabled={busy || note.trim().length < 5} onClick={() => act({action: 'contested', note: note.trim()}, 'Pedido de correção enviado.')}>Enviar correção</button><button type="button" className={s.secondary} onClick={() => setContest(false)}>Voltar</button></> : <button type="button" className={s.secondary} disabled={busy} onClick={() => setContest(true)}>Pedir correção</button>)}</div>{feedback}</div>;
}
export function Upload({done, fiscal}: {done: () => void; fiscal?: boolean}) {
  const {company, send} = usePortal(), {busy, run, feedback} = useAction(), [sector, setSector] = useState<Sector>(fiscal ? 'FISCAL' : company.sectors[0] ?? 'GENERAL'), [kind, setKind] = useState('OTHER'), [competence, setCompetence] = useState(thisMonth), [result, setResult] = useState('');
  return <div className={s.sign} style={{background: '#f6fafb', borderColor: '#d5e3e9'}}>
    {fiscal ? <p className={s.muted}>Envie os XMLs, soltos ou em um ZIP. O sistema lê cada nota e separa em entrada, saída, prestado ou tomado, na competência certa.</p> : <div className={s.form}>
      <Select label="Setor" empty={null} options={company.sectors.map(value => ({value, text: sectorNames[value]}))} value={sector} change={v => setSector(v as Sector)}/><Select label="Tipo" empty={null} options={uploadKinds.map(value => ({value, text: fileKinds[value]!}))} value={kind} change={setKind}/><Text label="Competência" type="month" hint="Deixe vazio se não tiver" value={competence} change={setCompetence}/></div>}
    <div className={s.actions}><FilePick primary multiple label={fiscal ? 'Escolher XMLs ou ZIP' : 'Escolher arquivos'} accept={fiscal ? '.xml,.zip' : '.pdf,.png,.jpg,.jpeg,.xml,.csv,.txt,.docx,.xlsx'} disabled={busy} pick={files => void run(async () => {
      const added: Added[] = [], zips: string[] = [], failed: string[] = []; let count = 0; setResult('');
      for (const file of files) try {
        if (fiscal && /\.zip$/i.test(file.name)) { const {fileName, base64} = await readUpload(file), zip = await send<Zip>(`/companies/${company.id}/zip`, 'POST', {fileName, base64}); zips.push(zipSummary(fileName, zip)); count += zip.added; continue; }
        added.push(await send<Added>(`/companies/${company.id}/files`, 'POST', {...await readUpload(file), sector, kind, ...(competence && !fiscal ? {competence} : {})})); } catch (error) { failed.push(`${file.name}: ${error instanceof Error ? error.message : 'não foi enviado'}`); }
      if (added.length || zips.length) { setResult([summary(added), ...zips].filter(Boolean).join('\n')); done(); }
      if (failed.length) throw new Error(failed.join(' '));
      count += added.length;
      return count === 1 ? 'Arquivo enviado.' : count ? `${count} arquivos enviados.` : 'Nenhuma nota nova.';
    })}/></div>{busy && <p role="status" className={s.muted}>Enviando e conferindo…</p>}{feedback}{result && <p className={s.muted} style={{whiteSpace: 'pre-line'}}>{result}</p>}</div>;
}
const shortKinds: Record<string, string> = {NFE: 'NF-e', NFCE: 'NFC-e', NFSE: 'NFS-e', CTE: 'CT-e', EVENT: 'Evento'};
type Item = {description: string; quantityMilli: string | number | null; unit: string | null; amountCents: string | null; ncm: string | null; cfop: string | null; service: string | null};
export function InvoicesView() {
  const {company, send, version, changed} = usePortal(), [competence, setCompetence] = useState(thisMonth), [side, setSide] = useState(''), [open, setOpen] = useState<Note | null>(null), [sending, setSending] = useState(false), allowed = company.sectors.includes('FISCAL');
  const state = useLoad<{notes: Note[]; events: unknown[]}>(send, allowed && /^20\d{2}-\d{2}$/.test(competence) ? `/companies/${company.id}/invoices?competence=${competence}` : null, version), notes = state.data?.notes ?? [], shown = notes.filter(n => !side || n.direction === side);
  const total = shown.reduce((sum, n) => sum + BigInt(n.amountCents ?? '0'), 0n);
  if (!allowed) return <section className={s.panel}><p className={s.muted}>O seu acesso não inclui o setor Fiscal.</p></section>;
  return <section className={s.panel} aria-labelledby="notes-title"><div className={s.panelHead}><div><h2 id="notes-title">Notas fiscais</h2><span className={s.muted}>Enviadas por você ou importadas pelo escritório</span></div>{company.canWrite && <button type="button" className={s.primary} aria-expanded={sending} onClick={() => setSending(!sending)}><Icon name="upload" size={17}/>Enviar notas</button>}</div>
    {sending && <Upload fiscal done={changed}/>}
    <div className={s.bar}><label>Competência<input type="month" value={competence} onChange={e => setCompetence(e.target.value)}/></label><div className={s.pills} role="group" aria-label="Tipo de operação"><button type="button" aria-pressed={!side} onClick={() => setSide('')}>Todas {notes.length}</button>{Object.entries(directionNames).map(([key, text]) => <button key={key} type="button" aria-pressed={side === key} onClick={() => setSide(key)}>{text} {notes.filter(n => n.direction === key).length}</button>)}</div></div>
    <Loading of="as notas" {...state}>{state.data && <><p><b>{shown.length}</b> {shown.length === 1 ? 'nota' : 'notas'}{side && <> · total de <b>{reais(String(total))}</b></>}</p>
      <RecordTable name="notas fiscais" rows={shown} empty="Nenhuma nota nesta competência." columns={[{label: 'Emissão', text: n => day(n.issuedOn), sort: n => n.issuedOn ?? ''}, {label: 'Tipo', text: n => shortKinds[n.kind] ?? n.kind}, {label: 'Número', text: n => n.number ?? '—', sort: n => Number(n.number) || 0}, {label: 'Quem', text: n => n.counterpart ?? '—'}, {label: 'Operação', text: n => directionNames[n.direction ?? ''] ?? 'Conferir'}, {label: 'Valor', text: n => reais(n.amountCents), sort: n => Number(n.amountCents ?? 0)}]}
        actions={n => <button type="button" className={s.secondary} aria-label={`Abrir nota ${n.number ?? ''}`} onClick={() => setOpen(n)}>Abrir</button>}/></>}</Loading>
    {open && <NoteDialog note={open} close={() => setOpen(null)}/>}</section>;
}
function NoteDialog({note, close}: {note: Note; close: () => void}) {
  const {send} = usePortal(), [xml, showXml] = useState(false), items = useLoad<{items: Item[]}>(send, note.origin === 'client' && note.fileId === note.id ? null : `/invoices/${note.id}`), path = note.fileId ? `/files/${note.fileId}/content` : note.documentId ? `/documents/${note.documentId}/content` : '';
  useEffect(() => showXml(false), [note.id]);
  return <DetailDialog title={`${shortKinds[note.kind] ?? note.kind} ${note.number ?? ''}`} subtitle={note.counterpart ?? ''} close={close}><div className={s.portal}>
    <Facts items={[{label: 'Operação', value: directionNames[note.direction ?? ''] ?? 'Conferir com o escritório'}, {label: 'Emissão', value: day(note.issuedOn)}, {label: 'Valor', value: reais(note.amountCents)}, {label: 'Série', value: note.series ?? '—'}, ...(note.accessKey ? [{label: 'Chave', value: note.accessKey, copy: note.accessKey}] : [])]}/>
    {note.warning && <p className={s.muted} style={{marginTop: 12}}>{note.warning}</p>}
    {!items.error && items.data && items.data.items.length > 0 && <><h3>Itens</h3><div className={s.table}><table><thead><tr><th scope="col">Descrição</th><th scope="col">Códigos</th><th scope="col" className={s.value}>Quantidade</th><th scope="col" className={s.value}>Valor</th></tr></thead><tbody>{items.data.items.map((i, n) => <tr key={n}><td>{i.description}</td><td>{[i.ncm && 'NCM ' + i.ncm, i.cfop && 'CFOP ' + i.cfop, i.service && 'Serviço ' + i.service].filter(Boolean).join(' · ') || '—'}</td><td className={s.value}>{i.quantityMilli === null ? '—' : String(Number(i.quantityMilli) / 1000).replace('.', ',')} {i.unit}</td><td className={s.value}>{reais(i.amountCents)}</td></tr>)}</tbody></table></div></>}
    {path && (xml ? <Preview path={path} send={send} title="XML da nota"/> : <div className={s.actions}><button type="button" className={s.secondary} onClick={() => showXml(true)}>Ver e baixar o XML</button></div>)}
  </div></DetailDialog>;
}
