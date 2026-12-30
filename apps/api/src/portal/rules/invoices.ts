import { at, findByKey, firstScalar, parseFiscalXml, safeXml } from '../../official/official-formats.js';

export type Direction = 'IN' | 'OUT' | 'TAKEN' | 'PROVIDED';
export type InvoiceFile = {kind: 'NFE' | 'NFCE' | 'NFSE' | 'CTE' | 'EVENT' | 'UNREADABLE'; title: string; competence: string | null; direction: Direction | null;
  accessKey: string | null; amountCents: string | null; issuedOn: string | null; warning: string | null};
const only = (value: unknown) => String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const names = {NFE: 'NF-e', NFCE: 'NFC-e', NFSE: 'NFS-e', CTE: 'CT-e'} as const;

/** Which side of the note the company is on. The type of operation (tpNF) solves the entry note issued by the company itself. */
export function classifyInvoice(xml: string, companyCnpj: string): InvoiceFile {
  const company = only(companyCnpj), none = {competence: null, direction: null, accessKey: null, amountCents: null, issuedOn: null};
  let root: ReturnType<typeof safeXml>;
  try { root = safeXml(xml); } catch { return {kind: 'UNREADABLE', title: 'XML que não abriu', ...none, warning: 'O arquivo não é um XML válido.'}; }
  const event = findByKey(root, ['infEvento']);
  if (event !== undefined && findByKey(root, ['infNFe', 'infCte']) === undefined) {
    const code = firstScalar(event, [['tpEvento']]), key = only(firstScalar(event, [['chNFe'], ['chCTe'], ['chNFSe']])), day = firstScalar(event, [['dhEvento'], ['dhRegEvento']])?.slice(0, 10) ?? null;
    const label = code === '110111' ? 'Cancelamento' : code === '110110' ? 'Carta de correção' : 'Evento ' + (code ?? 'sem código');
    // Year and month are inside the access key of NF-e and CT-e (positions 3 to 6), so the event stays in the folder of its note.
    const month = /^\d{6}/.test(key) && key.length === 44 ? `20${key.slice(2, 4)}-${key.slice(4, 6)}` : day?.slice(0, 7) ?? null;
    return {kind: 'EVENT', title: `${label}${key.length === 44 ? ' da nota ' + Number(key.slice(25, 34)) : ''}`, competence: month && /-(0[1-9]|1[0-2])$/.test(month) ? month : null, direction: null,
      accessKey: key || null, amountCents: null, issuedOn: day, warning: null};
  }
  let note: ReturnType<typeof parseFiscalXml>;
  try { note = parseFiscalXml(xml); } catch { return {kind: 'UNREADABLE', title: 'XML não reconhecido', ...none, warning: 'O tipo de documento não foi reconhecido. O escritório vai conferir.'}; }
  const kind = note.kind === 'NFE' || note.kind === 'NFCE' || note.kind === 'CTE' ? note.kind : 'NFSE', issuer = only(note.issuerCnpj) === company, recipient = only(note.recipientCnpj) === company;
  let direction: Direction | null = null, warning: string | null = null;
  if (kind === 'NFE' || kind === 'NFCE') {
    const entry = firstScalar(findByKey(root, ['infNFe']), [['ide', 'tpNF']]) === '0';
    if (issuer) direction = entry ? 'IN' : 'OUT';
    else if (recipient) { direction = 'IN'; if (entry) { direction = 'OUT'; warning = 'O fornecedor emitiu uma nota de entrada para esta empresa. Confira se é devolução.'; } }
  } else if (kind === 'NFSE') direction = issuer ? 'PROVIDED' : recipient ? 'TAKEN' : null;
  else {
    const cte = findByKey(root, ['infCte']), role = firstScalar(cte, [['ide', 'toma3', 'toma'], ['ide', 'toma03', 'toma'], ['ide', 'toma4', 'toma'], ['ide', 'toma']]);
    const payer = only(firstScalar(cte, [['ide', 'toma4', 'CNPJ']]) ?? firstScalar(at(cte, [({'0': 'rem', '1': 'exped', '2': 'receb', '3': 'dest'} as Record<string, string>)[role ?? ''] ?? 'none']), [['CNPJ']]));
    if (issuer) direction = 'PROVIDED';
    else if (payer === company) direction = 'TAKEN';
    else if (recipient || ['rem', 'exped', 'receb', 'dest'].some(part => only(firstScalar(cte, [[part, 'CNPJ']])) === company)) warning = 'A empresa aparece no frete, mas quem paga é outra. Confira.';
  }
  if (!direction && !warning) warning = 'O CNPJ desta empresa não aparece na nota. Confira se foi enviada para a empresa certa.';
  return {kind, title: `${names[kind]} ${note.documentNumber}${note.series ? ' · série ' + note.series : ''}`.slice(0, 180), competence: note.competence, direction,
    accessKey: note.accessKey, amountCents: note.grossAmountCents, issuedOn: note.issuedAt.slice(0, 10), warning};
}
