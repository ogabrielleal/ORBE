import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';

const text = z.string().min(1).max(1024).regex(/^[^\x00-\x1f\x7f]+$/);
const path = text.refine(value => isAbsolute(value) && !/^[\\/]{2}/.test(value));
const pix = {
  CLIENT_ID: text, CLIENT_SECRET: text, CERT_FILE: path, KEY_FILE: path,
  MERCHANT_NAME: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 .-]{0,24}$/),
  MERCHANT_CITY: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 .-]{0,14}$/),
  AUTO_BRANCH: z.string().regex(/^\d{1,5}$/),
  AUTO_CNPJ: z.string().regex(/^\d{14}$/),
  ACCOUNT: z.string().regex(/^[1-9]\d{0,19}$/)
};
const schemas = {
  smtp: z.object({
    HOST: z.string().max(253).regex(/^([a-z0-9-]+\.)+[a-z]{2,}$/i),
    PORT: z.enum(['465','587']), USER: text, PASSWORD: text,
    FROM: z.string().email().max(254), TEST_TO: z.string().email().max(254)
  }),
  sandbox: z.object({...pix, SANDBOX_KEY: text.max(77)}),
  production: z.object({...pix, PIX_KEY: text.max(77)})
};
export type Section = keyof typeof schemas;
const sections = Object.keys(schemas) as Section[];
type Draft = { revision: string; values: Record<string,string> };
const visible = new Set(['HOST','PORT','FROM','MERCHANT_NAME','MERCHANT_CITY']);
const optional = new Set(['ACCOUNT','TEST_TO','AUTO_CNPJ','AUTO_BRANCH']);
export class DraftError extends Error {}

function storage(section: Section) {
  if (!sections.includes(section)) throw new DraftError('Integração inválida.');
  const root = process.env.ORBE_SETTINGS_DIR || join(process.env.LOCALAPPDATA || homedir(),'ORBE','local','settings');
  const master = Buffer.from(process.env.ORBE_BILLING_ENCRYPTION_KEY || '', 'base64');
  if (!isAbsolute(root) || master.length !== 32) throw Error('Armazenamento indisponível.');
  return { root, file: join(root,section+'.enc'),
    key: Buffer.from(hkdfSync('sha256',master,'orbe-settings-v1',section,32)) };
}

function read(section: Section, file=storage(section).file): Draft {
  const {key} = storage(section);
  let bytes: Buffer;
  try { bytes = readFileSync(file); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {revision:'',values:{}};
    throw e;
  }
  const decipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  decipher.setAuthTag(bytes.subarray(12,28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString());
}

function missing(section: Section, draft: Draft) {
  return Object.keys(schemas[section].shape).filter(k=>!optional.has(k) && !draft.values[k]);
}
function summary(section: Section,draft: Draft) {
  return {section,revision:draft.revision,missing:missing(section,draft),configured:Object.keys(draft.values),
    values:Object.fromEntries(Object.entries(draft.values).filter(([k])=>visible.has(k)))};
}
export function listDrafts() {
  return sections.map(section=>summary(section,read(section)));
}

// Synchronous read/replace keeps the revision check atomic within the local API process.
export function saveDraft(section: Section, body: unknown) {
  const {root,file,key} = storage(section);
  const input = z.object({revision:z.string(),values:z.record(z.string(),z.string().nullable())}).strict().safeParse(body);
  if (!input.success) throw new DraftError('Dados inválidos.');
  const current = read(section);
  if (current.revision !== input.data.revision) throw new DraftError('Configuração alterada. Recarregue a página.');
  const values = {...current.values};
  for (const [k,v] of Object.entries(input.data.values)) {
    if (!Object.hasOwn(schemas[section].shape,k)) throw new DraftError('Campo inválido.');
    if (v===null) delete values[k];
    else if (v!=='') values[k]=v;
  }
  if (section==='smtp' && values.PASSWORD && !input.data.values.PASSWORD &&
      ['HOST','USER','PORT'].some(k=>values[k]!==current.values[k]))
    throw new DraftError('Informe uma nova senha ou remova a anterior ao trocar servidor, porta ou usuário.');
  if (!schemas[section].partial().strict().safeParse(values).success)
    throw new DraftError('Confira os formatos, os limites e os caminhos absolutos dos arquivos.');
  const draft = {revision:randomUUID(),values};
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  const content = Buffer.concat([cipher.update(JSON.stringify(draft)),cipher.final()]);
  mkdirSync(root,{recursive:true,mode:0o700});
  const tmp = file+'.'+draft.revision;
  writeFileSync(tmp,Buffer.concat([iv,cipher.getAuthTag(),content]),{flag:'wx',mode:0o600});
  try { renameSync(tmp,file); } catch(e) { unlinkSync(tmp); throw e; }
  return summary(section,draft);
}

// Only server-side commands can consume credentials. Never return this through HTTP.
export function savedEnvironment(section: Section, snapshot?:string) {
  const draft = read(section,snapshot);
  if (missing(section,draft).length) throw Error('Preencha os campos obrigatórios nas configurações da plataforma.');
  const prefix = section==='smtp'?'ORBE_SMTP_':'ORBE_INTER_';
  const result:Record<string,string> = {};
  for (const key of Object.keys(schemas[section].shape)) result[prefix+key]=draft.values[key]??'';
  if (section!=='smtp') result.ORBE_INTER_MODE=section;
  return result;
}
