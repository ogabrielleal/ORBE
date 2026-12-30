import { createHash } from 'node:crypto';

export type Passage = {label: string; content: string};
const entities: Record<string, string> = {nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ordm: 'º', ordf: 'ª', deg: '°', sect: '§',
  ndash: '–', mdash: '—', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', middot: '·', hellip: '…', bull: '•', laquo: '«', raquo: '»', shy: '',
  acute: '´', cedil: '¸', uml: '¨', times: '×', divide: '÷', euro: '€', sup1: '¹', sup2: '²', sup3: '³', frac12: '½'};
const accents: Record<string, string> = {acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308', cedil: '\u0327'};
function decode(text: string) {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+\d*));?/gi, (all, decimal?: string, hex?: string, name?: string) => {
    if (decimal || hex) {
      const code = decimal ? Number(decimal) : parseInt(hex!, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }
    const known = entities[name!.toLowerCase()];
    if (known !== undefined) return known;
    const letter = name!.match(/^([a-z])(acute|grave|circ|tilde|uml|cedil)$/i);
    return letter ? (letter[1] + accents[letter[2]!.toLowerCase()]!).normalize('NFC') : all;
  });
}

const BLOCKS = /^(p|div|br|li|tr|h[1-6]|table|section|article|blockquote|ul|ol|hr|td|th)$/;
/** Readable text of an official page. Revoked wording, shown as crossed out, is left out. */
export function htmlText(html: string) {
  const source = html.replace(/<!--[\s\S]*?-->/g, '');
  const tag = /<(\/?)([a-z][a-z0-9]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
  let out = '', from = 0;
  for (let match = tag.exec(source); match; match = tag.exec(source)) {
    out += source.slice(from, match.index).replace(/\s+/g, ' ');
    from = tag.lastIndex;
    const name = match[2]!.toLowerCase();
    if (BLOCKS.test(name)) out += name === 'td' || name === 'th' ? ' ' : '\n';
    if (match[1]) continue;
    const crossed = ['strike', 's', 'del'].includes(name) || /text-decoration[^;"']*line-through/i.test(match[3]!);
    if (!crossed && !['script', 'style', 'noscript', 'head', 'nav', 'footer', 'select', 'button'].includes(name)) continue;
    // Skip up to the matching end. A tag that is never closed must not hide the rest of the law.
    const pair = new RegExp(`<(/?)${name}\\b[^>]*>`, 'gi');
    pair.lastIndex = from;
    let depth = 1;
    for (let next = pair.exec(source); next; next = pair.exec(source)) {
      depth += next[1] ? -1 : 1;
      if (!depth) { from = tag.lastIndex = pair.lastIndex; break; }
    }
  }
  out += source.slice(from);
  return cleanLines(decode(out));
}
// Bytes 80 to 9F of windows-1252 that some decoders leave as control characters.
const controls: Record<string, string> = {'\x85': '…', '\x91': '‘', '\x92': '’', '\x93': '“', '\x94': '”', '\x95': '•', '\x96': '–', '\x97': '—'};
function cleanLines(text: string) {
  return text.normalize('NFC').replace(/[\x80-\x9f]/g, c => controls[c] ?? ' ').split('\n').map(line => line.replace(/[\s\u00a0\u200b]+/g, ' ').trim()).filter(Boolean).join('\n');
}
const STARTS = /^(["“]|Art(?:igo|\.)\s*\d|§|Parágrafo único|[IVXLC]+\s*[-–—]\s|[a-z]\)\s|\d+(?:\.\d+)*\s*[-–—)]\s|ANEXO\b|CAP[ÍI]TULO\b|(?:SUB)?SEÇÃO\b|T[ÍI]TULO\b|LIVRO\b|Notas?:|Redação\s)/;
const PROVISION = /^(Art(?:igo|\.)\s*\d|§|Parágrafo único|[IVXLC]+\s*[-–—]\s|[a-z]\)\s|ANEXO\b|CAP[ÍI]TULO\b|(?:SUB)?SEÇÃO\b|T[ÍI]TULO\b|LIVRO\b)/;
/** A PDF breaks lines by width and repeats the heading of each page. This joins each provision again. */
export function pdfLines(pages: string[]) {
  const starts = pages.map(page => cleanLines(page).split('\n'));
  const often = (line: string) => pages.length > 3 && starts.filter(p => p.slice(0, 2).some(l => l.slice(0, 18) === line.slice(0, 18))).length > pages.length / 2;
  const lines: string[] = [];
  for (const page of starts) page.forEach((line, i) => {
    if ((i < 2 && often(line)) || /^(página\s+)?\d+(\s*(de|\/)\s*\d+)?$/i.test(line) ) return;
    // The compilation announces each article in a line of its own. It ends any open note.
    if (/^Art\.\s*\d+[ºo°]?(-[A-Z]+)?$/.test(line)) { lines.push(''); return; }
    if (lines.length && !STARTS.test(line)) lines[lines.length - 1] = lines.at(-1)!.replace(/(?<=[a-zà-ú])-$/, '') + ' ' + line;
    else lines.push(line);
  });
  return withoutOldWording(lines).join('\n');
}
/** The Bahia compilation quotes the former wording in notes. Only the current wording can support an answer. */
function withoutOldWording(lines: string[]) {
  const kept: string[] = [];
  let note = false, quoted = false;
  for (const line of lines) {
    if (!line) { note = quoted = false; continue; }
    const closes = /["”]\s*[.;,]?(\s*\([^)]*\)[.;,:]?)?$/.test(line);
    if (/^(Notas?:|Redação\s)/.test(line)) { note = true; quoted = false; continue; }
    if (quoted) { quoted = !closes; continue; }
    if (note && /^["“]/.test(line)) { quoted = !closes; continue; }
    if (note && !PROVISION.test(line)) continue;
    note = false;
    kept.push(line);
  }
  return kept;
}

const LIMIT = 1600;
function pieces(lines: string[]) {
  const parts: string[] = [];
  let current = '';
  for (const line of lines.flatMap(l => l.length <= LIMIT ? [l] : l.match(new RegExp(`[\\s\\S]{1,${LIMIT}}(?=\\s|$)|[\\s\\S]{1,${LIMIT}}`, 'g')) ?? [])) {
    if (current && current.length + line.length + 1 > LIMIT) { parts.push(current); current = ''; }
    current += (current ? '\n' : '') + line.trim();
  }
  if (current) parts.push(current);
  return parts;
}
const FOOTER = /^(Este conteúdo não substitui o publicado|Gravar Comentário|Comentário$|REPORTAR ERRO)/i;
/** One passage per article or annex; long ones are divided at the end of a provision. */
export function passagesOf(text: string): Passage[] {
  const groups: {label: string; lines: string[]}[] = [];
  let sawArticle = false;
  const lines = text.split('\n'), end = lines.findIndex(line => FOOTER.test(line));
  for (const line of end > 0 ? lines.slice(0, end) : lines) {
    const article = line.match(/^Art(?:igo|\.)?\s*(\d+(?:\.\d{3})*)\s*[ºo°]?\s*((?:-\s*[A-Z]{1,2})?)(?![a-zà-ú])/);
    const annex = sawArticle && line.length < 200 ? line.match(/^ANEXO\s+([IVXLC]+|ÚNICO)(?!\p{L})/iu) : null;
    const services = sawArticle && /^Lista de serviços anexa/i.test(line);
    if (article) { sawArticle = true; groups.push({label: 'Art. ' + article[1]!.replaceAll('.', '') + article[2]!.replace(/\s/g, ''), lines: [line]}); }
    else if (services) groups.push({label: 'Lista de serviços', lines: [line]});
    else if (annex) groups.push({label: 'Anexo ' + annex[1]!.toUpperCase(), lines: [line]});
    else if (groups.length) groups.at(-1)!.lines.push(line);
    else if (!sawArticle) groups.push({label: '', lines: [line]});
  }
  // The menu and the heading before the first article are not part of the law.
  const body = sawArticle ? groups.filter(g => g.label) : groups.length ? [{label: 'Trecho', lines: groups.flatMap(g => g.lines)}] : [];
  return body.flatMap(group => {
    const parts = pieces(group.lines);
    return parts.map((content, i) => ({label: parts.length > 1 ? `${group.label} · parte ${i + 1}` : group.label, content}));
  });
}
/** Subject of each passage: the title of the law and, from the second part on, the beginning of the article. */
export function contexts(title: string, passages: Passage[]) {
  const heads = new Map<string, string>();
  return passages.map(p => {
    const label = plain(p.label), head = heads.get(label);
    if (head === undefined && label !== 'Trecho') heads.set(label, p.content.split('\n')[0]!.slice(0, 300));
    return (title + (head ? '\n' + head : '')).slice(0, 700);
  });
}
export const fingerprint = (passages: Passage[]) => createHash('sha256').update(passages.map(p => p.label + '\n' + p.content).join('\n\n')).digest('hex');
export const plain = (label: string) => label.replace(/ · parte \d+$/, '');

export type Difference = {label: string; change: 'added' | 'removed' | 'changed'};
export function differences(before: Passage[], after: Passage[]): Difference[] {
  const group = (list: Passage[]) => {
    const map = new Map<string, string>();
    for (const p of list) map.set(plain(p.label), (map.get(plain(p.label)) ?? '') + '\n' + p.content);
    return map;
  };
  const old = group(before), now = group(after), out: Difference[] = [];
  for (const [label, content] of now) if (!old.has(label)) out.push({label, change: 'added'}); else if (old.get(label) !== content) out.push({label, change: 'changed'});
  for (const label of old.keys()) if (!now.has(label)) out.push({label, change: 'removed'});
  return out;
}

/** The law writes the name in full and people write the initials. Either one counts as the same term. */
const synonyms: [RegExp, string, string][] = [
  [/\bdifal\b/i, 'DIFAL', 'diferença alíquota interna interestadual'], [/\bicms[\s-]*st\b/i, 'ICMS-ST', 'ICMS substituição tributária'],
  [/\b(?:iva[\s-]*st|mva)\b/i, 'IVA-ST', 'margem valor'], [/\bcsll\b/i, 'CSLL', 'contribuição social lucro'],
  [/\birpj\b/i, 'IRPJ', 'imposto renda pessoas jurídicas'], [/\birrf\b/i, 'IRRF', 'imposto renda fonte'],
  [/\biss(?:qn)?\b/i, 'ISS', 'imposto serviços qualquer natureza'], [/\bcofins\b/i, 'COFINS', 'contribuição financiamento seguridade social'],
  [/\bpis\b/i, 'PIS', 'programa integração social'], [/\bdas\b(?=\s*(?:$|[?.,]|em\b|do simples))/i, 'DAS', 'documento único arrecadação']];
const fillers = /\b(qual|quais|quando|quanto|quantos|quem|onde|como|porque|por que|existe|existem|pode|podem|posso|devo|deve|preciso|precisa|diz|fala|sobre|lei|regra|favor|explique|me)\b/gi;
export type Query = {text: string; articles: string[]; terms: string[]; meanings: string[]; taxes: string[]};
/** Taxes named in the question, by initials or in full. The laws of these taxes come first. */
const taxNames: [string, RegExp][] = [['ISS', /\biss(?:qn)?\b|imposto sobre servi/i], ['CSLL', /\bcsll\b|contribuição social sobre o lucro/i],
  ['IRPJ', /\birpj\b|imposto (?:de|sobre a) renda.*(?:jurídica|lucro)|lucro (?:presumido|real)/i], ['IRRF', /\birrf\b|imposto (?:de|sobre a) renda.*fonte/i],
  ['ICMS', /\bicms\b/i], ['IPI', /\bipi\b/i], ['IBS', /\bibs\b/i], ['CBS', /\bcbs\b/i], ['IS', /imposto seletivo/i], ['PIS', /\bpis\b/i],
  ['COFINS', /\bcofins\b/i], ['SIMPLES', /\bsimples\b/i], ['DIFAL', /\bdifal\b/i]];
export function readQuery(question: string): Query {
  const articles = [...question.matchAll(/\bart(?:igos?|s?\.)?\s*(\d+)\s*[ºo°]?\s*(-\s*[a-z]\b)?/gi)].map(m => 'Art. ' + m[1] + (m[2] ?? '').replace(/\s/g, '').toUpperCase());
  let text = question.replace(/\bart(?:igos?|s?\.)?\s*\d+\s*[ºo°]?\s*(-\s*[a-z]\b)?/gi, ' ');
  const terms: string[] = [], meanings: string[] = [], taxes = taxNames.filter(([, pattern]) => pattern.test(text)).map(([tax]) => tax);
  for (const [pattern, term, meaning] of synonyms) if (pattern.test(text)) {
    text = text.replace(new RegExp(pattern.source, 'gi'), ' ');
    terms.push(term); meanings.push(meaning);
  }
  return {terms, meanings, taxes, text: text.replace(fillers, ' ').replace(/\s+/g, ' ').trim(), articles: [...new Set(articles)].slice(0, 5)};
}
