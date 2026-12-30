import { createHash } from 'node:crypto';

/** section: titles of the chapter and section, or the article that brings a new wording of another law. */
export type Passage = {label: string; content: string; section?: string};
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
export function htmlText(html: string, nested = false): string {
  const source = html.replace(/<!--[\s\S]*?-->|<!doctype[^>]*>/gi, '');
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
  const text = decode(out);
  // Some official pages keep the text as escaped HTML inside the page.
  return !nested && /<\/(?:p|div)>/i.test(text) ? htmlText(text, true) : cleanLines(text);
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
  const closing = (line: string) => pages.length > 3 && starts.filter(p => p.slice(-2).some(l => l.slice(0, 18) === line.slice(0, 18))).length > pages.length / 2;
  const lines: string[] = [];
  for (const page of starts) page.forEach((line, i) => {
    if ((i < 2 && often(line)) || (i >= page.length - 2 && closing(line)) || /^(página\s+)?\d+(\s*(de|\/)\s*\d+)?$/i.test(line) ) return;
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
const STRUCTURE = [/^(?:LIVRO|PARTE)\s+(?:[IVXLC]+|ÚNIC[AO]|GERAL|ESPECIAL)(?!\p{L})/iu, /^T[ÍI]TULO\s+(?:[IVXLC]+|ÚNICO)(?!\p{L})/iu, /^CAP[ÍI]TULO\s+(?:[IVXLC]+|ÚNICO)(?:-[A-Z])?(?!\p{L})/iu,
  /^SE[ÇC][ÃA]O\s+(?:[IVXLC]+|ÚNICA)(?:-[A-Z])?(?!\p{L})/iu, /^SUBSE[ÇC][ÃA]O\s+(?:[IVXLC]+|ÚNICA)(?:-[A-Z])?(?!\p{L})/iu];
const level = (line: string) => line.length <= 220 ? STRUCTURE.findIndex(pattern => pattern.test(line)) : -1;
const NOTE = /^\(?(?:Reda[çc][ãa]o dada|Inclu[íi]d|Vide|Vig[êe]ncia|Produ[çc][ãa]o de efeito|Regulamento|Renumerad)/i;
const isTitle = (line: string) => line.length <= 160 && /^\p{Lu}/u.test(line) && !/[.;:,]$/.test(line) && !/\d|R\$|[“”"]/.test(line) && !PROVISION.test(line) && !NOTE.test(line);
/** The title of a section comes before its first article. Without this it would stay at the end of the previous one. */
function takeTitles(lines: string[], keep: number) {
  let from = lines.length;
  while (from > keep && (level(lines[from - 1]!) >= 0 || isTitle(lines[from - 1]!) || NOTE.test(lines[from - 1]!))) from--;
  const first = lines.findIndex((line, i) => i >= from && level(line) >= 0);
  // Without a chapter or section, only the last line can be the title of the article.
  if (first < 0) return lines.length > keep && isTitle(lines.at(-1)!) ? lines.splice(-1) : [];
  return lines.splice(first).filter(line => !NOTE.test(line));
}
function updateTitles(titles: string[], block: string[]) {
  let at = 5, named = true;
  for (const line of block) {
    const found = level(line);
    if (found >= 0) {
      at = found; titles.length = at;
      titles[at] = line.replace(STRUCTURE[at]!, '').replace(/^[\s:–—-]+/, '').replace(/\s*\((?:Reda|Inclu|Vide|Vig|Prod)[^)]*\)\s*/gi, '').trim();
      named = !!titles[at];
    } else if (!named) { titles[at] = line; named = true; }
    else titles[5] = line;
  }
}
const FOOTER = /^(Este conteúdo não substitui o publicado|Gravar Comentário|Comentário$|REPORTAR ERRO)/i;
/** One passage per article or annex; long ones are divided at the end of a provision. */
export function passagesOf(text: string): Passage[] {
  const groups: {label: string; lines: string[]; section?: string}[] = [];
  let sawArticle = false, amending: {label: string; line: string} | undefined;
  const titles: string[] = [];
  // Rows of dots stand for the parts that an amending law does not repeat.
  const lines = text.split('\n').map(line => line.replace(/(?:\.\s?){6,}/g, '… ').trim()).filter(line => !/^["“”\s…]*(?:\(NR\))?$/.test(line)), end = lines.findIndex(line => FOOTER.test(line));
  const start = Math.max(0, lines.findIndex(line => /^RESPOSTA À CONSULTA TRIBUTÁRIA/.test(line)));
  for (const line of lines.slice(start, end > start ? end : undefined)) {
    // "Art. 4º a 7º 7/9" and "Art. 13-A 11" are lines of a table of contents.
    const index = /^Art\.?\s*\d+\S*(?:\s+(?:a|e)\s+\d+|\s+\d+(?:\/\d+)?$)/.test(line);
    const article = index ? null : line.match(/^Art(?:igo|\.)?\s*(\d+(?:\.\d{3})*)\s*[ºo°]?((?:\s?-[A-Z]{1,2}(?![A-Za-zà-ú])|\s*-\s*[A-Z]{1,2}(?=\s*[.–-]))?)(?![a-zà-ú])/);
    const quoted = amending && line.match(/^["“]\s*Art(?:igo|\.)?\s*(\d+(?:\.\d{3})*)\s*[ºo°]?((?:\s?-[A-Z]{1,2}(?![A-Za-zà-ú])|\s*-\s*[A-Z]{1,2}(?=\s*[.–-]))?)(?![a-zà-ú])/);
    const annex = sawArticle && line.length < 200 ? line.match(/^ANEXO\s+([IVXLC]+|ÚNICO)(?!\p{L})/iu) : null;
    const services = sawArticle && /^Lista de serviços anexa/i.test(line);
    if (article) {
      sawArticle = true;
      const last = groups.at(-1);
      if (last) updateTitles(titles, takeTitles(last.lines, last.label ? 1 : 0));
      const label = 'Art. ' + article[1]!.replaceAll('.', '') + article[2]!.replace(/\s/g, '');
      amending = /passam? a vigorar|seguintes? (?:altera|reda)|acrescid/i.test(line) ? {label, line} : undefined;
      groups.push({label, lines: [line], section: titles.slice(2).filter(Boolean).slice(-3).join(' › ').slice(0, 260) || titles[1] || undefined});
    }
    else if (quoted) groups.push({label: `${amending!.label} → Art. ${quoted[1]!.replaceAll('.', '')}${quoted[2]!.replace(/\s/g, '')}`, lines: [line], section: amending!.line.slice(0, 260)});
    else if (services) groups.push({label: 'Lista de serviços', lines: [line]});
    else if (annex) groups.push({label: 'Anexo ' + annex[1]!.toUpperCase(), lines: [line]});
    else if (groups.length) groups.at(-1)!.lines.push(line);
    else groups.push({label: '', lines: [line]});
  }
  // The menu and the heading before the first article are not part of the law.
  const body = sawArticle ? groups.filter(g => g.label) : groups.length ? [{label: 'Trecho', lines: groups.flatMap(g => g.lines)}] : [];
  return body.flatMap(group => {
    const parts = pieces(group.lines);
    return parts.map((content, i) => ({label: parts.length > 1 ? `${group.label} · parte ${i + 1}` : group.label, content, ...(group.section ? {section: group.section} : {})}));
  });
}
/** Subject of each passage: the title of the law, its chapter or section and, from the second part on, the beginning of the article. */
export function contexts(title: string, passages: Passage[]) {
  const heads = new Map<string, string>();
  return passages.map(p => {
    const label = plain(p.label), head = heads.get(label);
    if (head === undefined && label !== 'Trecho') heads.set(label, p.content.split('\n')[0]!.slice(0, 300));
    return [title, p.section, head].filter(Boolean).join('\n').slice(0, 700);
  });
}
export const fingerprint = (passages: Passage[]) => createHash('sha256').update(passages.map(p => p.label + '\n' + (p.section ? p.section + '\n' : '') + p.content).join('\n\n')).digest('hex');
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
  [/\bpis\b/i, 'PIS', 'programa integração social'], [/\bdas\b(?=\s*(?:$|[?.,]|em\b|do simples))/i, 'DAS', 'documento único arrecadação'],
  // Everyday words and the ones the law uses.
  [/\bvence(?:m|r|u)?\b|\bvencimentos?\b/i, 'vencimento', 'prazo recolhimento'], [/\brevendas?\b|\brevender\b/i, 'revenda', 'comercialização'],
  [/\bcompras?\b|\bcomprar\b/i, 'compra', 'aquisição'], [/\bpatrona(?:l|is)\b/i, 'patronal', 'cargo empresa'], [/\bfolha\b/i, 'folha', 'remunerações']];
const fillers = /\b(cobra|cobram|cobrada|aplica|usar|uso|qual|quais|quando|quanto|quantos|quem|onde|como|porque|por que|existe|existem|pode|podem|posso|devo|deve|preciso|precisa|diz|fala|sobre|lei|regra|favor|explique|me)\b/gi;
export type Query = {text: string; articles: string[]; terms: string[]; meanings: string[]; taxes: string[];
  /** The question without the name of the tax: it says what the person wants to know about it. */
  subject: string; subjectTerms: string[]; subjectMeanings: string[]};
/** Taxes named in the question, by initials or in full. The laws of these taxes come first. */
const taxNames: [string, RegExp][] = [['ISS', /\biss(?:qn)?\b|imposto sobre servi/i], ['CSLL', /\bcsll\b|contribuição social sobre o lucro/i],
  ['IRPJ', /\birpj\b|imposto (?:de|sobre a) renda.*(?:jurídica|lucro)|lucro (?:presumido|real)/i], ['IRRF', /\birrf\b|imposto (?:de|sobre a) renda.*fonte/i],
  ['ICMS', /\bicms\b/i], ['IPI', /\bipi\b/i], ['IBS', /\bibs\b/i], ['CBS', /\bcbs\b/i], ['IS', /imposto seletivo/i], ['PIS', /\bpis\b/i],
  ['COFINS', /\bcofins\b/i], ['SIMPLES', /\bsimples\b/i], ['DIFAL', /\bdifal\b/i]];
const bases: Record<string, string> = {a: '[aáàâã]', c: '[cç]', e: '[eéê]', i: '[ií]', o: '[oóôõ]', u: '[uúü]', ' ': '\\s+'};
/** Cities of the base named in the question, and the question without them: a federal law does not name cities. */
export function readCities(question: string, cities: string[]) {
  let rest = question;
  const named = cities.filter(city => {
    const letters = [...city.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')].map(c => bases[c] ?? (/\w/.test(c) ? c : '.')).join('');
    const pattern = new RegExp(`(?<!\\p{L})(?:(?:n[oa]|em|de|d[oa])\\s+(?:cidade|município)?\\s*(?:de\\s+)?)?${letters}(?!\\p{L})`, 'giu');
    if (!pattern.test(question)) return false;
    rest = rest.replace(pattern, ' ');
    return true;
  });
  return {named, rest: rest.replace(/\s+/g, ' ').trim()};
}
export function readQuery(question: string): Query {
  const articles = [...question.matchAll(/\bart(?:igos?|s?\.)?\s*(\d+)\s*[ºo°]?\s*(-\s*[a-z]\b)?/gi)].map(m => 'Art. ' + m[1] + (m[2] ?? '').replace(/\s/g, '').toUpperCase());
  let text = question.replace(/\bart(?:igos?|s?\.)?\s*\d+\s*[ºo°]?\s*(-\s*[a-z]\b)?/gi, ' ');
  const terms: string[] = [], meanings: string[] = [], taxes = taxNames.filter(([, pattern]) => pattern.test(text)).map(([tax]) => tax);
  for (const [pattern, term, meaning] of synonyms) if (pattern.test(text)) {
    text = text.replace(new RegExp(pattern.source, 'gi'), ' ');
    terms.push(term); meanings.push(meaning);
  }
  text = text.replace(fillers, ' ').replace(/\s+/g, ' ').trim();
  const about = terms.map((term, i) => [term, meanings[i]!] as const).filter(([term]) => !taxes.includes(term));
  return {terms, meanings, taxes, text, subject: text.replace(/\b(?:icms|ipi|ibs|cbs|simples(?:\s+nacional)?)\b/gi, ' ').replace(/\s+/g, ' ').trim(),
    subjectTerms: about.map(a => a[0]), subjectMeanings: about.map(a => a[1]), articles: [...new Set(articles)].slice(0, 5)};
}
