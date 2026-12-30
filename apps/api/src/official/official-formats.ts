import { isValidCnpj, normalizeCnpj } from '../common/cnpj.js';
import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

export type FiscalXmlKind = 'NFE' | 'NFCE' | 'CTE' | 'NFSE_ABRASF' | 'NFSE_NACIONAL';
export type SpedKind = 'EFD_ICMS_IPI' | 'EFD_CONTRIBUICOES' | 'ECD' | 'ECF';
export type EsocialEventCode =
  | 'S-1000' | 'S-1005' | 'S-1010' | 'S-1020'
  | 'S-2200' | 'S-2205' | 'S-2206' | 'S-2230' | 'S-2299'
  | 'S-2300' | 'S-2399' | 'S-1200' | 'S-1210' | 'S-1298'
  | 'S-1299' | 'S-2500' | 'S-2501';

export interface ParsedFiscalXml {
  kind: FiscalXmlKind;
  accessKey: string | null;
  documentNumber: string;
  series: string | null;
  issuedAt: string;
  issuerCnpj: string | null;
  recipientCnpj: string | null;
  grossAmountCents: string;
  taxAmountCents: string;
  taxAmountBasis: 'V_TOT_TRIB' | 'V_ICMS' | 'ISS';
  competence: string;
  xmlHash: string;
  normalized: Record<string, unknown>;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: false,
  allowBooleanAttributes: false,
  htmlEntities: false
});

type XmlValue = string | number | boolean | null | XmlValue[] | { [key: string]: XmlValue };
const MAX_XML_BYTES = 10 * 1024 * 1024;
const MAX_SPED_BYTES = 30 * 1024 * 1024;

export function safeXml(xml: string): XmlValue {
  if (typeof xml !== 'string' || !xml.trim()) throw new Error('XML content is required.');
  if (Buffer.byteLength(xml, 'utf8') > MAX_XML_BYTES) throw new Error('XML exceeds the 10 MB processing limit.');
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DTD and entity declarations are not allowed.');
  const validation = XMLValidator.validate(xml, { allowBooleanAttributes: false });
  if (validation !== true) throw new Error(`Malformed XML: ${'err' in validation ? validation.err.msg : 'invalid document'}.`);
  return parser.parse(xml) as XmlValue;
}

export function object(value: XmlValue | undefined): Record<string, XmlValue> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, XmlValue> : undefined;
}
export function scalar(value: XmlValue | undefined): string | null {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim() || null;
  return null;
}
function child(node: XmlValue | undefined, key: string): XmlValue | undefined {
  const record = object(node);
  if (!record) return undefined;
  const found = Object.entries(record).find(([name]) => name.toLowerCase() === key.toLowerCase());
  return found?.[1];
}
export function at(node: XmlValue | undefined, path: string[]): XmlValue | undefined {
  return path.reduce<XmlValue | undefined>((current, key) => child(current, key), node);
}
export function firstScalar(node: XmlValue | undefined, paths: string[][]): string | null {
  for (const path of paths) {
    const value = scalar(at(node, path));
    if (value !== null) return value;
  }
  return null;
}
export function findByKey(node: XmlValue | undefined, keys: string[]): XmlValue | undefined {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const entry of node) { const found = findByKey(entry, keys); if (found !== undefined) return found; }
    return undefined;
  }
  for (const [key, value] of Object.entries(node)) {
    if (keys.some((candidate) => candidate.toLowerCase() === key.toLowerCase())) return value;
    const found = findByKey(value, keys);
    if (found !== undefined) return found;
  }
  return undefined;
}
function decimalCents(value: string | null, field: string): string {
  if (value === null || !/^-?\d+(?:[.,]\d{1,2})?$/.test(value)) throw new Error(`${field} is missing or is not a valid decimal amount.`);
  const negative = value.startsWith('-');
  const unsigned = negative ? value.slice(1) : value;
  const [whole, fraction = ''] = unsigned.replace(',', '.').split('.');
  const cents = BigInt(whole!) * 100n + BigInt((fraction + '00').slice(0, 2));
  return (negative ? -cents : cents).toString();
}
function isoDate(value: string | null, field: string): string {
  if (!value) throw new Error(`${field} is missing.`);
  let date = value.slice(0, 10);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(date)) { const [day, month, year] = date.split('/'); date = `${year}-${month}-${day}`; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${field} must contain a valid ISO or DD/MM/YYYY date.`);
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year!, month! - 1, day!));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month! - 1 || parsed.getUTCDate() !== day!) throw new Error(`${field} must contain a real calendar date.`);
  return date;
}
function normalizeFiscalCnpj(value: string | null): string | null {
  if (!value) return null;
  const cnpj = normalizeCnpj(value);
  if (!isValidCnpj(cnpj)) throw new Error('Fiscal XML contains an invalid CNPJ field.');
  return cnpj;
}
function attr(node: XmlValue | undefined, name: string): string | null {
  return scalar(child(node, `@_${name}`));
}

export function parseFiscalXml(xml: string, expected?: FiscalXmlKind): ParsedFiscalXml {
  const parsed = safeXml(xml);
  const infNfe = findByKey(parsed, ['infNFe']);
  const infCte = findByKey(parsed, ['infCte']);
  const isNationalNfse = /<\s*(?:[A-Za-z_][\w.-]*:)?infNFSe\b/.test(xml) || /<\s*(?:[A-Za-z_][\w.-]*:)?infDPS\b/.test(xml);
  const infNfseNational = isNationalNfse ? findByKey(parsed, ['infNFSe', 'infDPS']) : undefined;
  const infNfse = isNationalNfse ? undefined : findByKey(parsed, ['InfNfse', 'InfNfseRps']);
  let kind: FiscalXmlKind;
  let accessKey: string | null = null;
  let documentNumber: string | null = null;
  let series: string | null = null;
  let issuedAt: string | null = null;
  let issuerCnpj: string | null = null;
  let recipientCnpj: string | null = null;
  let gross: string | null = null;
  let tax: string | null = null;
  let taxAmountBasis: ParsedFiscalXml['taxAmountBasis'] = 'V_ICMS';

  if (infNfe !== undefined) {
    kind = firstScalar(infNfe, [['ide', 'mod']]) === '65' ? 'NFCE' : 'NFE';
    accessKey = (attr(infNfe, 'Id')?.replace(/^NFe/i, '') ?? firstScalar(parsed, [['protNFe', 'infProt', 'chNFe']]))?.toUpperCase() ?? null;
    documentNumber = firstScalar(infNfe, [['ide', 'nNF']]);
    series = firstScalar(infNfe, [['ide', 'serie']]);
    issuedAt = firstScalar(infNfe, [['ide', 'dhEmi'], ['ide', 'dEmi']]);
    issuerCnpj = firstScalar(infNfe, [['emit', 'CNPJ']]);
    recipientCnpj = firstScalar(infNfe, [['dest', 'CNPJ']]);
    gross = firstScalar(infNfe, [['total', 'ICMSTot', 'vNF']]);
    tax = firstScalar(infNfe, [['total', 'ICMSTot', 'vTotTrib'], ['total', 'ICMSTot', 'vICMS']]);
    taxAmountBasis = firstScalar(infNfe, [['total', 'ICMSTot', 'vTotTrib']]) !== null ? 'V_TOT_TRIB' : 'V_ICMS';
  } else if (infCte !== undefined) {
    kind = 'CTE';
    accessKey = (attr(infCte, 'Id')?.replace(/^CTe/i, '') ?? firstScalar(parsed, [['protCTe', 'infProt', 'chCTe']]))?.toUpperCase() ?? null;
    documentNumber = firstScalar(infCte, [['ide', 'nCT']]);
    series = firstScalar(infCte, [['ide', 'serie']]);
    issuedAt = firstScalar(infCte, [['ide', 'dhEmi'], ['ide', 'dEmi']]);
    issuerCnpj = firstScalar(infCte, [['emit', 'CNPJ']]);
    recipientCnpj = firstScalar(infCte, [['dest', 'CNPJ'], ['rem', 'CNPJ'], ['receb', 'CNPJ']]);
    gross = firstScalar(infCte, [['vPrest', 'vTPrest']]);
    tax = scalar(findByKey(at(infCte, ['imp', 'ICMS']), ['vICMS']));
  } else if (infNfseNational !== undefined) {
    kind = 'NFSE_NACIONAL';
    documentNumber = firstScalar(infNfseNational, [['nNFSe'], ['nDPS']]);
    series = firstScalar(infNfseNational, [['serie']]);
    issuedAt = firstScalar(infNfseNational, [['dhProc'], ['dhEmi'], ['dCompet']]);
    issuerCnpj = firstScalar(infNfseNational, [['emit', 'CNPJ'], ['prest', 'CNPJ']]);
    recipientCnpj = firstScalar(infNfseNational, [['toma', 'CNPJ'], ['dest', 'CNPJ']]);
    gross = firstScalar(infNfseNational, [['valores', 'vServPrest', 'vServ'], ['valores', 'vServPrest'], ['valores', 'vServ']]);
    tax = firstScalar(infNfseNational, [['valores', 'trib', 'tribMun', 'tribISSQN', 'vISSQN'], ['valores', 'vISSQN']]) ?? '0';
    taxAmountBasis = 'ISS';
    accessKey = attr(infNfseNational, 'Id')?.replace(/^(NFS|DPS)/i, '') ?? firstScalar(parsed, [['chaveAcesso']]);
  } else if (infNfse !== undefined) {
    kind = 'NFSE_ABRASF';
    documentNumber = firstScalar(infNfse, [['Numero'], ['IdentificacaoNfse', 'Numero']]);
    series = firstScalar(infNfse, [['IdentificacaoRps', 'Serie']]);
    issuedAt = firstScalar(infNfse, [['DataEmissao'], ['DataEmissaoNfse']]);
    issuerCnpj = firstScalar(infNfse, [['PrestadorServico', 'IdentificacaoPrestador', 'Cnpj'], ['Prestador', 'CpfCnpj', 'Cnpj']]);
    recipientCnpj = firstScalar(infNfse, [['TomadorServico', 'IdentificacaoTomador', 'CpfCnpj', 'Cnpj'], ['Tomador', 'IdentificacaoTomador', 'CpfCnpj', 'Cnpj']]);
    gross = firstScalar(infNfse, [['Servico', 'Valores', 'ValorServicos'], ['ValoresNfse', 'ValorLiquidoNfse']]);
    tax = firstScalar(infNfse, [['ValoresNfse', 'ValorIss'], ['Servico', 'Valores', 'ValorIss']]) ?? '0';
    taxAmountBasis = 'ISS';
    accessKey = firstScalar(infNfse, [['CodigoVerificacao']]);
  } else {
    throw new Error('Unsupported fiscal XML. Supported layouts: NF-e/NFC-e, CT-e and ABRASF NFS-e.');
  }
  if (expected && expected !== kind) throw new Error(`XML layout is ${kind}, not the requested ${expected}.`);
  if (['NFE','NFCE','CTE'].includes(kind) && (!accessKey || !/^[A-Z0-9]{44}$/.test(accessKey))) throw new Error('NF-e/NFC-e/CT-e XML must contain a valid 44-character access key (numeric or alphanumeric CNPJ format).');
  const date = isoDate(issuedAt, 'Issue date');
  // Preserve the national NFS-e timestamp, including the issuer's UTC offset.
  // A DPS can also supply only a civil date via dCompet.
  let issueValue = date;
  if (kind === 'NFSE_NACIONAL' && issuedAt && issuedAt.length > 10) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.test(issuedAt)
        || !Number.isFinite(Date.parse(issuedAt))) {
      throw new Error('Issue date must contain a valid timestamp.');
    }
    issueValue = issuedAt;
  }
  if (!documentNumber) throw new Error('Fiscal XML document number is missing.');
  const grossCents = decimalCents(gross, 'Gross amount');
  const taxCents = decimalCents(tax ?? '0', 'Tax amount');
  if (BigInt(grossCents) < 0n || BigInt(taxCents) < 0n) throw new Error('Gross and tax amounts cannot be negative in a fiscal XML import.');
  const issuer = normalizeFiscalCnpj(issuerCnpj);
  const recipient = normalizeFiscalCnpj(recipientCnpj);
  const hash = createHash('sha256').update(xml, 'utf8').digest('hex');
  return {
    kind: expected === 'NFCE' ? 'NFCE' : kind,
    accessKey,
    documentNumber,
    series,
    issuedAt: issueValue,
    issuerCnpj: issuer,
    recipientCnpj: recipient,
    grossAmountCents: grossCents,
    taxAmountCents: taxCents,
    taxAmountBasis,
    competence: date.slice(0, 7),
    xmlHash: hash,
    normalized: { layout: kind, documentNumber, series, issuedAt: issueValue, issuerCnpj: issuer, recipientCnpj: recipient, grossAmountCents: grossCents, taxAmountCents: taxCents, taxAmountBasis }
  };
}

export interface SpedValidationResult {
  kind: SpedKind;
  validStructure: boolean;
  totalRecords: number;
  recordCounts: Record<string, number>;
  missingRecords: string[];
  countMismatches: Array<{ recordCode: string; declared: number; actual: number }>;
  warnings: string[];
  contentHash: string;
  handoff: 'PVA_REQUIRED';
}

const SPED_REQUIRED: Record<SpedKind, string[]> = {
  EFD_ICMS_IPI: ['0000', '0001', '0990', '9001', '9900', '9990', '9999'],
  EFD_CONTRIBUICOES: ['0000', '0001', '0990', '9001', '9900', '9990', '9999'],
  ECD: ['0000', '0001', 'I001', 'J001', '9001', '9900', '9990', '9999'],
  ECF: ['0000', '0001', '0010', '0990', '9001', '9900', '9990', '9999']
};

export function validateSpedText(kind: SpedKind, content: string): SpedValidationResult {
  if (!['EFD_ICMS_IPI', 'EFD_CONTRIBUICOES', 'ECD', 'ECF'].includes(kind)) throw new Error('Unsupported SPED file type.');
  if (typeof content !== 'string' || !content.trim()) throw new Error('SPED file content is required.');
  if (Buffer.byteLength(content, 'utf8') > MAX_SPED_BYTES) throw new Error('SPED file exceeds the 30 MB validation limit.');
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd();
  const lines = normalized.split('\n').filter((line) => line.length > 0);
  if (lines.length < 3) throw new Error('SPED file is too short to be valid.');
  const records: Array<{ code: string; fields: string[]; line: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.startsWith('|') || !line.endsWith('|')) throw new Error(`SPED line ${i + 1} must start and end with a pipe delimiter.`);
    const parts = line.split('|');
    const code = parts[1] ?? '';
    if (!/^[0-9A-Z]{4}$/.test(code)) throw new Error(`SPED line ${i + 1} has an invalid record code.`);
    records.push({ code, fields: parts.slice(2, -1), line: i + 1 });
  }
  if (records[0]?.code !== '0000') throw new Error('SPED file must start with record 0000.');
  if (records.at(-1)?.code !== '9999') throw new Error('SPED file must end with record 9999.');
  if (records.filter((record) => record.code === '0000').length !== 1 || records.filter((record) => record.code === '9999').length !== 1) throw new Error('SPED file must contain exactly one opening 0000 and one closing 9999 record.');
  const counts: Record<string, number> = {};
  for (const record of records) counts[record.code] = (counts[record.code] ?? 0) + 1;
  const declaredTotal = Number(records.at(-1)?.fields[0]);
  const warnings: string[] = [];
  const totalMismatch = !Number.isSafeInteger(declaredTotal) || declaredTotal !== records.length;
  if (totalMismatch) warnings.push(`Record 9999 declares ${String(records.at(-1)?.fields[0])}; ${records.length} lines were found.`);
  const missingRecords = SPED_REQUIRED[kind].filter((code) => !counts[code]);
  if (!counts['9900']) warnings.push('Record 9900 was not found; record occurrence totals cannot be cross-checked.');
  const countMismatches: SpedValidationResult['countMismatches'] = [];
  const declared9900Codes = new Set<string>();
  for (const record of records.filter((entry) => entry.code === '9900')) {
    const target = record.fields[0];
    const declared = Number(record.fields[1]);
    if (!target || !Number.isSafeInteger(declared) || declared < 0) {
      warnings.push(`Invalid 9900 record at line ${record.line}.`);
      countMismatches.push({ recordCode: 'INVALID_9900', declared: -1, actual: -1 });
      continue;
    }
    if (declared9900Codes.has(target)) { warnings.push(`Duplicate 9900 declaration for ${target}.`); countMismatches.push({ recordCode: `DUPLICATE_${target}`, declared, actual: counts[target] ?? 0 }); continue; }
    declared9900Codes.add(target);
    const actual = counts[target] ?? 0;
    if (declared !== actual) countMismatches.push({ recordCode: target, declared, actual });
  }
  for (const code of Object.keys(counts).filter((recordCode) => recordCode !== '9900')) {
    if (!declared9900Codes.has(code)) { warnings.push(`Record ${code} has no matching 9900 count declaration.`); countMismatches.push({ recordCode: `MISSING_9900_${code}`, declared: -1, actual: counts[code] ?? 0 }); }
  }
  const blockNineStart = records.findIndex((record) => record.code === '9001');
  if (blockNineStart >= 0) {
    const record9990 = records.find((record) => record.code === '9990');
    const declaredBlockNine = Number(record9990?.fields[0]);
    const actualBlockNine = records.length - blockNineStart;
    if (!Number.isSafeInteger(declaredBlockNine) || declaredBlockNine !== actualBlockNine) {
      warnings.push(`Record 9990 declares ${String(record9990?.fields[0])}; ${actualBlockNine} records were found in block 9.`);
      countMismatches.push({ recordCode: 'BLOCK_9', declared: Number.isFinite(declaredBlockNine) ? declaredBlockNine : -1, actual: actualBlockNine });
    }
  }
  if (kind.startsWith('EFD_') && !counts['C100'] && !counts['A100'] && !counts['D100']) warnings.push('No common document-detail record (C100/A100/D100) was found; verify whether the file has movement records.');
  const contentHash = createHash('sha256').update(normalized, 'utf8').digest('hex');
  const validStructure = missingRecords.length === 0 && countMismatches.length === 0 && !totalMismatch;
  return { kind, validStructure, totalRecords: records.length, recordCounts: counts, missingRecords, countMismatches, warnings, contentHash, handoff: 'PVA_REQUIRED' };
}

const ESOCIAL_EVENT_TAGS: Record<EsocialEventCode, string> = {
  'S-1000': 'evtInfoEmpregador', 'S-1005': 'evtTabEstab', 'S-1010': 'evtTabRubrica', 'S-1020': 'evtTabLotacao',
  'S-2200': 'evtAdmissao', 'S-2205': 'evtAltCadastral', 'S-2206': 'evtAltContratual', 'S-2230': 'evtAfastTemp', 'S-2299': 'evtDeslig',
  'S-2300': 'evtTSVInicio', 'S-2399': 'evtTSVTermino', 'S-1200': 'evtRemun', 'S-1210': 'evtPgtos', 'S-1298': 'evtReabreEvPer',
  'S-1299': 'evtFechaEvPer', 'S-2500': 'evtProcTrab', 'S-2501': 'evtTribProcTrab'
};
export function validateEsocialEventXml(xml: string, eventCode: EsocialEventCode) {
  if (!Object.hasOwn(ESOCIAL_EVENT_TAGS,eventCode)) throw new Error('Unsupported eSocial event code.');
  const parsed = safeXml(xml);
  const root = object(parsed);
  if (!root || !Object.keys(root).some((key) => key.toLowerCase() === 'esocial')) throw new Error('eSocial XML must have an eSocial root element.');
  const eventNode = findByKey(parsed, [ESOCIAL_EVENT_TAGS[eventCode]]);
  if (eventNode === undefined) throw new Error(`Expected eSocial event element ${ESOCIAL_EVENT_TAGS[eventCode]} was not found for ${eventCode}.`);
  const id = attr(eventNode, 'Id');
  if (!id || !/^ID[0-9]{34}$/.test(id)) throw new Error('eSocial event Id must follow the 36-character ID + 34-digit format.');
  const signature = findByKey(parsed, ['Signature']);
  const hash = createHash('sha256').update(xml, 'utf8').digest('hex');
  return {
    eventCode,
    eventTag: ESOCIAL_EVENT_TAGS[eventCode],
    eventId: id,
    xmlHash: hash,
    signaturePresent: signature !== undefined,
    signatureStatus: signature === undefined ? 'MISSING' as const : 'PRESENT_NOT_CRYPTOGRAPHICALLY_VERIFIED' as const,
    transmissionAllowed: false as const,
    nextStep: signature === undefined ? 'SIGN_WITH_ICP_BRASIL_CERTIFICATE' as const : 'VERIFY_XMLDSIG_AND_SCHEMA' as const
  };
}

export function decodeDocumentBytes(bytes: Buffer, mediaType: string): string {
  if (bytes.length === 0) throw new Error('Stored document is empty.');
  if (mediaType.toLowerCase().includes('xml')) return bytes.toString('utf8');
  const utf8 = bytes.toString('utf8');
  if (!utf8.includes('\uFFFD')) return utf8;
  return new TextDecoder('windows-1252').decode(bytes);
}
