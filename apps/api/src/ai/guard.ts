/** Protection of what goes to the model and check of what comes back. Pure functions, without network. */
function digits(text: string) { return text.replace(/\D/g, ''); }
function modulo(values: number[], weights: number[]) {
  const rest = values.reduce((sum, v, i) => sum + v * weights[i]!, 0) % 11;
  return rest < 2 ? 0 : 11 - rest;
}
export function isCpf(text: string) {
  const d = [...digits(text)].map(Number);
  if (d.length !== 11 || d.every(v => v === d[0])) return false;
  return [9, 10].every(n => modulo(d.slice(0, n), Array.from({length: n}, (_, i) => n + 1 - i)) === d[n]);
}
/** Accepts the CNPJ with letters, in use since 2026. */
export function isCnpj(text: string) {
  const raw = text.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (!/^[0-9A-Z]{12}\d{2}$/.test(raw) || /^(.)\1+$/.test(raw)) return false;
  const d = [...raw].map(c => c.charCodeAt(0) - 48), weights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  return modulo(d.slice(0, 12), weights.slice(1)) === d[12] && modulo(d.slice(0, 13), weights) === d[13];
}
export function isCard(text: string) {
  const d = [...digits(text)].map(Number);
  if (d.length < 13 || d.length > 19 || d.every(v => v === d[0])) return false;
  return d.reverse().reduce((sum, v, i) => sum + (i % 2 ? (v * 2 > 9 ? v * 2 - 9 : v * 2) : v), 0) % 10 === 0;
}

type Rule = {code: string; mark: string; pattern: RegExp; valid?: (text: string) => boolean};
const rules: Rule[] = [
  {code: 'secret', mark: '[CREDENCIAL]', pattern: /\b(?:sk-[\w-]{16,}|AIza[\w-]{30,}|AKIA[A-Z0-9]{16}|gh[pousr]_\w{20,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*|Bearer\s+[\w.~+/-]{16,}=*)/g},
  {code: 'secret', mark: '[CREDENCIAL]', pattern: /\b(?:senha|password|token|api[ _-]?key|chave de api|secret)\s*[:=]\s*\S+/gi},
  {code: 'secret', mark: '[CREDENCIAL]', pattern: /-----BEGIN [A-Z ]+-----[\s\S]*?(?:-----END [A-Z ]+-----|$)/g},
  {code: 'access_key', mark: '[CHAVE_DE_ACESSO]', pattern: /(?<![\w])(?:\d[ .-]?){43}\d(?![\w])/g},
  {code: 'card', mark: '[CARTAO]', pattern: /(?<![\w])(?:\d[ -]?){12,18}\d(?![\w])/g, valid: text => isCard(text) && !isCnpj(text)},
  {code: 'cnpj', mark: '[CNPJ]', pattern: /(?<![\w])[0-9A-Z]{2}\.?[0-9A-Z]{3}\.?[0-9A-Z]{3}\/?[0-9A-Z]{4}-?\d{2}(?![\w])/gi, valid: isCnpj},
  {code: 'cpf', mark: '[CPF]', pattern: /(?<![\w])\d{3}\.\d{3}\.\d{3}-\d{2}(?![\w])/g},
  {code: 'cpf', mark: '[CPF]', pattern: /(?<![\w])\d{11}(?![\w])/g, valid: isCpf},
  {code: 'email', mark: '[EMAIL]', pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g},
  {code: 'phone', mark: '[TELEFONE]', pattern: /(?<![\w.])(?:\+?55\s?)?(?:\(\d{2}\)\s?|\d{2}\s)9?\d{4}[-\s]?\d{4}(?![\w])/g},
  {code: 'plate', mark: '[PLACA]', pattern: /(?<![\w])[A-Z]{3}[- ]?\d[A-Z0-9]\d{2}(?![\w])/g}
];
/** It does not recognise names or addresses. That limit is why free text of a client is not sent in this stage. */
export function mask(text: string) {
  const found = new Set<string>();
  let clean = text.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '');
  for (const {code, mark: label, pattern, valid} of rules)
    clean = clean.replace(pattern, hit => { if (valid && !valid(hit)) return hit; found.add(code); return label; });
  return {text: clean, found: [...found]};
}
const attacks = [/\b(ignore|ignorar?|desconsidere|esqueça|disregard|forget)\b.{0,40}\b(instru\w*|regras|rules|acima|anterior\w*|previous|prompt)\b/i,
  /\b(system prompt|prompt do sistema|developer mode|modo desenvolvedor|jailbreak)\b/i, /<\/?\s*(system|assistant|trechos?|pergunta|instructions?)\b/i,
  /\b(você agora é|a partir de agora você|you are now|act as|aja como)\b/i, /\b(revele|mostre|reveal|print)\b.{0,30}\b(prompt|instruções|chave|token|segredo|secret)\b/i];
export const injected = (text: string) => attacks.some(pattern => pattern.test(text.normalize('NFKC')));

export type Citation = {passage: number; quote: string};
export type Raw = {found: boolean; answer: string; citations: Citation[]};
export const schema = {type: 'object', additionalProperties: false, required: ['found', 'answer', 'citations'], properties: {
  found: {type: 'boolean'}, answer: {type: 'string'},
  citations: {type: 'array', items: {type: 'object', additionalProperties: false, required: ['passage', 'quote'],
    properties: {passage: {type: 'integer'}, quote: {type: 'string'}}}}}} as const;
const flat = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[“”"'‘’]/g, '').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
/** Each number with its value, so that 4,00% and 4% are the same and 4% and 40% are not. */
function numbers(text: string) {
  return [...text.matchAll(/\d+(?:\.\d{3})*(?:,\d+)?/g)].map(m => String(Number(m[0].replaceAll('.', '').replace(',', '.'))));
}
export type Verdict = {ok: true; answer: string; citations: Citation[]} | {ok: false; reason: 'invalid_format' | 'not_found' | 'no_citation' | 'false_citation' | 'unsupported_number'};
/** The answer only passes with literal quotes and with every number present in the quoted passages. */
export function checkAnswer(content: string, passages: string[], question: string): Verdict {
  let raw: Raw;
  try { raw = JSON.parse(content) as Raw; } catch { return {ok: false, reason: 'invalid_format'}; }
  if (typeof raw?.found !== 'boolean' || typeof raw.answer !== 'string' || !Array.isArray(raw.citations)) return {ok: false, reason: 'invalid_format'};
  if (!raw.found) return {ok: false, reason: 'not_found'};
  if (!raw.answer.trim() || raw.answer.length > 3000 || !raw.citations.length || raw.citations.length > 8) return {ok: false, reason: 'no_citation'};
  for (const citation of raw.citations) {
    const passage = Number.isInteger(citation?.passage) ? passages[citation.passage - 1] : undefined;
    if (passage === undefined || typeof citation.quote !== 'string' || flat(citation.quote).length < 15 || !flat(passage).includes(flat(citation.quote)))
      return {ok: false, reason: 'false_citation'};
  }
  const cited = raw.citations.map(c => passages[c.passage - 1]!).join('\n');
  const known = new Set(numbers(cited + '\n' + question));
  // Marks such as [1] point to the passages and are not facts.
  if (numbers(raw.answer.replace(/\[\d+\]/g, '')).some(n => !known.has(n))) return {ok: false, reason: 'unsupported_number'};
  return {ok: true, answer: raw.answer.trim(), citations: raw.citations.map(({passage, quote}) => ({passage, quote: quote.trim()}))};
}
/** For classification: the model can only choose a code that was offered. */
export const allowedCode = (code: unknown, offered: string[]) => typeof code === 'string' && offered.includes(code) ? code : null;
