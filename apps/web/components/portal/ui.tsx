'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../auth-provider';
import { apiRequest } from '../../lib/api';
import { readUpload } from '../../lib/documents';
import { amount, cents, type Check, type Company, type Kind } from '../../lib/portal';
import type { Choice } from '../../lib/choices';
import { Icon } from '../icon';
import s from './portal.module.css';

export type Task = {kind: Kind; id?: string; employeeId?: string};
export type Send = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
export type PortalContext = {company: Company; client: boolean; manage: boolean; send: Send; version: number; changed: () => void; start: (task: Task | null) => void; go: (view: string) => void};
const Context = createContext<PortalContext | null>(null);
export const PortalProvider = Context.Provider;
export function usePortal() {
  const value = useContext(Context);
  if (!value) throw new Error('usePortal must be used inside the portal.');
  return value;
}
/** Requests of the office in use. */
export function useSend(tenant: string, prefix: string): Send {
  const {getAccessToken} = useAuth();
  return useCallback(async <T,>(path: string, method?: string, body?: unknown) => apiRequest<T>(prefix + path, await getAccessToken(), {tenantId: tenant, method, body}), [getAccessToken, tenant, prefix]);
}
/** Reads a path and reads it again when `version` changes. The previous data stays on the screen meanwhile. */
export function useLoad<T>(send: Send, path: string | null, version = 0) {
  const [state, set] = useState<{path: string | null; data: T | null; error: string}>({path: null, data: null, error: ''});
  const [again, retry] = useState(0);
  useEffect(() => {
    if (path === null) return;
    let active = true;
    send<T>(path).then(data => { if (active) set({path, data, error: ''}); }, error => { if (active) set({path, data: null, error: error instanceof Error ? error.message : 'Não foi possível carregar.'}); });
    return () => { active = false; };
  }, [send, path, version, again]);
  const current = state.path === path;
  return {data: current ? state.data : null, error: current ? state.error : '', reload: useCallback(() => retry(n => n + 1), [])};
}
/** One action at a time, with its message. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), lock = useRef(false);
  const run = useCallback(async (work: () => Promise<string | void>) => {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    try { setMessage(await work() || ''); return true; }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível concluir.'); return false; }
    finally { lock.current = false; setBusy(false); }
  }, []);
  const feedback = <>{error && <p role="alert" className={s.error}>{error}</p>}{message && <p role="status" className={s.success}>{message}</p>}</>;
  return {busy, run, feedback, setError};
}
export function Loading({of, data, error, reload, children}: {of: string; data: unknown; error: string; reload: () => void; children: ReactNode}) {
  if (error) return <p role="alert" className={s.error}>{error} <button type="button" className={s.link} onClick={reload}>Tentar de novo</button></p>;
  return data === null ? <p role="status" className={s.muted}>Carregando {of}…</p> : <>{children}</>;
}

export function Field({label, hint, required, wide, children}: {label: string; hint?: string; required?: boolean; wide?: boolean; children: (id: string) => ReactNode}) {
  const id = useId();
  return <div className={s.field} data-wide={wide || undefined}><label htmlFor={id}>{label}{required && <b aria-hidden="true"> *</b>}</label>{children(id)}{hint && <small>{hint}</small>}</div>;
}
type Input = {label: string; value: string; change: (value: string) => void; hint?: string; required?: boolean; wide?: boolean; disabled?: boolean};
export function Text({label, value, change, hint, required, wide, disabled, type = 'text', max = 140, placeholder, numeric}: Input & {type?: string; max?: number; placeholder?: string; numeric?: boolean}) {
  return <Field {...{label, hint, required, wide}}>{id => <input id={id} type={type} value={value} maxLength={type === 'text' || type === 'email' || type === 'tel' ? max : undefined} disabled={disabled} required={required} placeholder={placeholder}
    inputMode={numeric ? 'numeric' : undefined} autoComplete="off" onChange={e => change(e.target.value)}/>}</Field>;
}
export const DateField = (props: Input) => <Text {...props} type="date"/>;
export function Area({label, value, change, hint, required, disabled, max = 1000, rows = 3}: Input & {max?: number; rows?: number}) {
  return <Field {...{label, hint, required}} wide>{id => <textarea id={id} rows={rows} maxLength={max} value={value} disabled={disabled} required={required} onChange={e => change(e.target.value)}/>}</Field>;
}
export function Select({label, value, change, hint, required, wide, disabled, options, empty = 'Escolha'}: Input & {options: readonly Choice[]; empty?: string | null}) {
  return <Field {...{label, hint, required, wide}}>{id => <select id={id} value={value} disabled={disabled} required={required} onChange={e => change(e.target.value)}>{empty !== null && <option value="">{empty}</option>}
    {options.map(o => <option key={o.value} value={o.value}>{o.text}</option>)}</select>}</Field>;
}
/** The text stays as typed. The value goes out in cents, and only when it can be read. */
export function Money({label, value, change, hint, required, wide, disabled}: Input) {
  const [text, setText] = useState(() => amount(value)), sent = useRef(value);
  useEffect(() => { if (value !== sent.current) { sent.current = value; setText(amount(value)); } }, [value]);
  const wrong = text.trim() !== '' && !cents(text);
  return <Field {...{label, required, wide}} hint={wrong ? 'Use o formato 1.234,56.' : hint}>{id => <div className={s.money}><span>R$</span><input id={id} inputMode="decimal" maxLength={18} value={text} disabled={disabled} required={required} aria-invalid={wrong || undefined} placeholder="0,00"
    onChange={e => { setText(e.target.value); sent.current = cents(e.target.value); change(sent.current); }} onBlur={() => { if (!wrong) setText(amount(cents(text))); }}/></div>}</Field>;
}
export function Toggle({label, value, change, hint, disabled}: {label: string; value: boolean; change: (value: boolean) => void; hint?: string; disabled?: boolean}) {
  return <label className={s.toggle}><input type="checkbox" checked={value} disabled={disabled} onChange={e => change(e.target.checked)}/><span>{label}{hint && <small>{hint}</small>}</span></label>;
}
export function Checks({list}: {list: readonly Check[]}) {
  const order = {block: 0, warn: 1, info: 2}, titles = {block: 'Corrigir', warn: 'Atenção', info: 'Saiba'};
  return list.length ? <ul className={s.checks} aria-label="Conferência">{[...list].sort((a, b) => order[a.level] - order[b.level]).map((c, i) => <li key={c.code + i} data-level={c.level}><b>{titles[c.level]}</b><span>{c.text}</span></li>)}</ul> : null;
}
export function FilePick({label, accept, multiple, disabled, pick, primary}: {label: string; accept?: string; multiple?: boolean; disabled?: boolean; pick: (files: File[]) => void; primary?: boolean}) {
  return <label className={primary ? s.pickPrimary : s.pick} data-disabled={disabled || undefined}><Icon name="upload" size={17}/>{label}
    <input type="file" accept={accept} multiple={multiple} disabled={disabled} onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) pick(files); }}/></label>;
}
export function CopyBox({label, value}: {label: string; value: string}) {
  const [done, mark] = useState(false), id = useId();
  return <div className={s.copy}><label htmlFor={id}>{label}</label><div><input id={id} readOnly value={value} onFocus={e => e.currentTarget.select()}/>
    <button type="button" className={s.secondary} onClick={() => void navigator.clipboard.writeText(value).then(() => mark(true), () => mark(false))}>{done ? 'Copiado' : 'Copiar'}</button></div></div>;
}

type Content = {fileName: string; mediaType: string; base64: string};
const bytes = (base64: string) => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
function text(content: Content) {
  const data = bytes(content.base64), xml = content.mediaType.includes('xml');
  const head = new TextDecoder('latin1').decode(data.slice(0, 200)), latin = /encoding=["']iso-8859-1/i.test(head);
  let value: string;
  try { value = new TextDecoder(latin ? 'latin1' : 'utf-8', {fatal: true}).decode(data); } catch { value = new TextDecoder('latin1').decode(data); }
  return (xml ? value.replace(/>\s*</g, '>\n<') : value).slice(0, 60_000);
}
/** Shows PDF, image and text without leaving the page. Other types can only be downloaded. Nothing of the file runs here. */
export function Preview({path, send, title}: {path: string; send: Send; title: string}) {
  const {data, error, reload} = useLoad<Content>(send, path), [url, setUrl] = useState('');
  const type = data?.mediaType ?? '', image = /^image\/(png|jpeg|webp)$/.test(type), pdf = type === 'application/pdf', plain = /^text\/|xml$|json$/.test(type);
  useEffect(() => {
    if (!data) return;
    const next = URL.createObjectURL(new Blob([bytes(data.base64)], {type: image || pdf ? type : 'application/octet-stream'}));
    setUrl(next);
    return () => { URL.revokeObjectURL(next); setUrl(''); };
  }, [data, image, pdf, type]);
  return <Loading of="o arquivo" data={data} error={error} reload={reload}>{data && <div className={s.preview}>
    {pdf && url ? <iframe src={url} title={title}/> : image && url ? <img src={url} alt={title}/> : plain ? <pre tabIndex={0}>{text(data)}</pre> : <p className={s.muted}>Este tipo de arquivo não tem prévia. Baixe para abrir.</p>}
    {url && <a className={s.secondary} href={url} download={data.fileName}>Baixar</a>}
  </div>}</Loading>;
}

export type Sent = {id: string; kind: string; fileName?: string};
/** Attachments of a request, each one with its kind, so the office does not have to guess. */
export function Attachments({kinds, names, value, change, upload, disabled}: {kinds: readonly string[]; names: Record<string, string>; value: Sent[]; change: (update: (current: Sent[]) => Sent[]) => void; upload: (file: Awaited<ReturnType<typeof readUpload>>) => Promise<{id: string}>; disabled?: boolean}) {
  const {busy, run, feedback} = useAction();
  return <div className={s.attachments}>{kinds.map(kind => {
    const files = value.filter(v => v.kind === kind);
    return <div key={kind}><div><b>{names[kind]}</b>{files.map(f => <span key={f.id}>{f.fileName ?? 'Arquivo enviado'} {!disabled && <button type="button" className={s.link} aria-label={'Retirar ' + (f.fileName ?? names[kind])} onClick={() => change(all => all.filter(x => x !== f))}>Retirar</button>}</span>)}</div>
      {!disabled && <FilePick label={files.length ? 'Outro' : 'Anexar'} accept=".pdf,.png,.jpg,.jpeg,.docx" multiple disabled={busy} pick={list => void run(async () => {
        for (const file of list) { const sent = await upload(await readUpload(file)); change(all => all.some(x => x.id === sent.id) ? all : [...all, {id: sent.id, kind, fileName: file.name}]); }
      })}/>}</div>;
  })}{busy && <p role="status" className={s.muted}>Enviando…</p>}{feedback}</div>;
}
