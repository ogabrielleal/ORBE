/** What SEFAZ answered about the documents of a batch. The first cStat of the reply belongs to the batch; each document has its own inside infProt. */
export interface SefazReply { statusCode: string | null; protocol: string | null; status: 'accepted' | 'submitted_externally' | 'rejected' | 'prepared' }
const tag = (xml: string, name: string) => xml.match(new RegExp(`<(?:[A-Za-z0-9_]+:)?${name}\\b[^>]*>([^<]+)<`, 'i'))?.[1]?.trim() ?? null;

export function readSefazReply(body: string): SefazReply {
  const documents = body.match(/<(?:[A-Za-z0-9_]+:)?infProt\b[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?infProt>/gi) ?? [];
  const codes = documents.length ? documents.map(xml => tag(xml, 'cStat')) : [tag(body, 'cStat')];
  const statusCode = codes.find(code => code !== '100') ?? codes[0] ?? null;
  const protocol = tag(body, 'nProt') ?? tag(body, 'nRec');
  const status = statusCode === '100' && protocol ? 'accepted' : protocol ? 'submitted_externally'
    : statusCode && statusCode !== '103' && statusCode !== '104' ? 'rejected' : 'prepared';
  return { statusCode, protocol, status };
}
