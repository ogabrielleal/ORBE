import { fingerprint, htmlText, passagesOf, pdfLines, type Passage } from './text.js';

/** Only official sites. The list is in the code so that a screen can never point the server to another address. */
export const OFFICIAL_HOSTS = ['www.planalto.gov.br', 'www2.camara.leg.br', 'www.in.gov.br', 'www.gov.br', 'legislacao.fazenda.sp.gov.br',
  'legislacao.prefeitura.sp.gov.br', 'mbusca.sefaz.ba.gov.br', 'assets.imprensaoficial.ms.gov.br', 'normasinternet2.receita.fazenda.gov.br',
  'sefaz.camacari.ba.gov.br', 'www.juazeiro.ba.gov.br', 'sefaz.eunapolis.ba.gov.br', 'portoseguro.ba.gov.br', 'www2.sefaz.salvador.ba.gov.br'];
const MAX_BYTES = 25_000_000;

export function officialUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !OFFICIAL_HOSTS.includes(url.hostname))
    throw new Error('Endereço fora da lista de sites oficiais.');
  return url;
}
async function download(address: string) {
  let url = officialUrl(address);
  for (let step = 0; step < 4; step++) {
    const response = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(60_000),
      headers: {'user-agent': 'Mozilla/5.0 (compatible; legal-text-monitor/1.0)', accept: 'text/html,application/pdf,application/json', 'accept-language': 'pt-BR'}});
    const next = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && next) { url = officialUrl(new URL(next, url).href); continue; }
    if (!response.ok) throw new Error('A página oficial respondeu HTTP ' + response.status + '.');
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error('A página oficial passou do tamanho aceito.');
      chunks.push(chunk);
    }
    return {bytes: Buffer.concat(chunks), type: response.headers.get('content-type') ?? ''};
  }
  throw new Error('A página oficial redirecionou vezes demais.');
}
export async function readDocument(bytes: Buffer, type: string): Promise<Passage[]> {
  if (type.includes('pdf') || bytes.subarray(0, 5).toString() === '%PDF-') {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), {mergePages: false});
    return passagesOf(pdfLines(text));
  }
  const declared = (type.match(/charset=([\w-]+)/i) ?? bytes.subarray(0, 3000).toString('latin1').match(/charset=["']?([\w-]+)/i))?.[1]?.toLowerCase();
  let text: string;
  try { text = new TextDecoder(declared ?? 'utf-8', {fatal: true}).decode(bytes); }
  catch { text = new TextDecoder('windows-1252').decode(bytes); }
  return passagesOf(htmlText(text));
}
type Segment = {textoIntegra?: string; compilado?: boolean; omitir?: boolean; tachado?: boolean; agendado?: boolean};
/** The federal revenue page loads its text from this address. Only the wording in force today is used: a scheduled change enters on its date. */
export function revenueRules(json: string) {
  const act = JSON.parse(json) as {outrosSegmentos?: Segment[]};
  if (!Array.isArray(act.outrosSegmentos)) throw new Error('A Receita mudou o formato da página.');
  return passagesOf(htmlText(act.outrosSegmentos.filter(s => s.compilado && !s.omitir && !s.tachado && !s.agendado && s.textoIntegra)
    .map(s => `<p>${s.textoIntegra}</p>`).join('\n')));
}
export async function collectSource(address: string) {
  const act = address.match(/^https:\/\/normasinternet2\.receita\.fazenda\.gov\.br\/#\/consulta\/externa\/(\d+)$/)?.[1];
  const {bytes, type} = await download(act ? `https://normasinternet2.receita.fazenda.gov.br/api/consulta-externa/ato/${act}/visao/vigente` : address);
  const passages = act ? revenueRules(bytes.toString('utf8')) : await readDocument(bytes, type);
  const characters = passages.reduce((n, p) => n + p.content.length, 0);
  // An error page or an empty shell must not become a new version of the law.
  if (characters < 200) throw new Error('A página abriu, mas o texto da norma não foi encontrado.');
  return {passages, characters, sha256: fingerprint(passages)};
}
