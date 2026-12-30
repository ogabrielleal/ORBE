import { fromBufferPromise } from 'yauzl';
import { findByKey, safeXml } from '../official/official-formats.js';

const maxRows = 20_000, maxColumns = 200, maxBytes = 30 * 1024 * 1024;
export function decodeText(raw: Buffer) {
  const text = new TextDecoder('utf-8').decode(raw).replace(/^\ufeff/, '');
  return text.includes('\ufffd') ? new TextDecoder('windows-1252').decode(raw) : text;
}
export function readCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 5).join('\n'), delimiter = [';', '\t', ',', '|'].map(d => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = []; let row: string[] = [], field = '', quoted = false;
  const close = () => { row.push(field); field = ''; if (row.some(cell => cell.trim())) rows.push(row.slice(0, maxColumns)); row = []; };
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const char = text[i]!;
    if (char === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (char === delimiter && !quoted) { row.push(field); field = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) { if (char === '\r' && text[i + 1] === '\n') i++; close(); }
    else field += char;
  }
  close();
  return rows;
}
const list = (value: unknown): unknown[] => value === undefined ? [] : Array.isArray(value) ? value : [value];
const record = (value: unknown) => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
function plain(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);
  const node = record(value);
  if (node.r !== undefined) return list(node.r).map(part => plain(record(part).t)).join('');
  return plain(node.t ?? node['#text']);
}
/** First sheet of a workbook. Numbers stay raw: whoever reads the column knows whether it is a date or a time. */
export async function readXlsx(raw: Buffer): Promise<string[][]> {
  const zip = await fromBufferPromise(raw, {strictFileNames: true}), parts = new Map<string, string>(); let total = 0;
  for await (const entry of zip.eachEntry()) {
    if (!/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(entry.fileName)) continue;
    total += entry.uncompressedSize;
    if (total > maxBytes) throw new Error('A planilha é grande demais. Envie um mês por vez.');
    const stream = await zip.openReadStreamPromise(entry), chunks: Buffer[] = []; let size = 0;
    for await (const chunk of stream) { size += (chunk as Buffer).length; if (size > maxBytes) throw new Error('A planilha é grande demais. Envie um mês por vez.'); chunks.push(chunk as Buffer); }
    parts.set(entry.fileName, Buffer.concat(chunks).toString('utf8'));
  }
  const name = [...parts.keys()].filter(key => key.includes('/sheet')).sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]))[0];
  if (!name) throw new Error('A planilha não tem nenhuma aba.');
  const shared = parts.has('xl/sharedStrings.xml') ? list(record(findByKey(safeXml(parts.get('xl/sharedStrings.xml')!), ['sst'])).si).map(plain) : [];
  const data = record(findByKey(safeXml(parts.get(name)!), ['sheetData'])), rows: string[][] = [];
  for (const line of list(data.row).slice(0, maxRows)) {
    const row: string[] = [];
    for (const item of list(record(line).c)) {
      const cell = record(item), ref = String(cell['@_r'] ?? ''), letters = /^[A-Z]+/.exec(ref)?.[0];
      const index = letters ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : row.length;
      if (index >= maxColumns) continue;
      while (row.length < index) row.push('');
      row[index] = cell['@_t'] === 's' ? shared[Number(plain(cell.v))] ?? '' : cell['@_t'] === 'inlineStr' ? plain(cell.is) : plain(cell.v);
    }
    if (row.some(value => value.trim())) rows.push(row);
  }
  return rows;
}
