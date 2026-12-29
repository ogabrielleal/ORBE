import type { validateFiscalDocumentBatch } from '../department-operations.js';

type ValidatedDocuments = ReturnType<typeof validateFiscalDocumentBatch>;
type Database = {query(sql: string, values: unknown[]): Promise<{rowCount: number | null}>};

// The caller owns the tenant transaction and checks the source files before the first insert.
export async function insertFiscalDocuments(
  db: Database, tenantId: string, batchId: string, establishmentId: string,
  userId: string, documents: ValidatedDocuments
) {
  const chunkSize = 250;
  for (let offset = 0; offset < documents.length; offset += chunkSize) {
    const chunk = documents.slice(offset, offset + chunkSize);
    const result = await db.query(`
      INSERT INTO tax.fiscal_documents (
        tenant_id, batch_id, establishment_id, source_document_id, document_type,
        document_key, document_number, series, issued_at, competence, issuer_cnpj,
        recipient_cnpj, gross_amount_cents, tax_amount_cents, content_hash, normalized_payload, created_by
      )
      SELECT $1, $2, $3, d."sourceDocumentId", d."documentType", d."documentKey", d."documentNumber",
        d.series, d."issuedAt", d.competence, d."issuerCnpj", d."recipientCnpj", d."grossAmountCents",
        d."taxAmountCents", d."contentHash", coalesce(d."normalizedPayload",'{}'::jsonb), $4
      FROM jsonb_to_recordset($5::jsonb) AS d(
        "sourceDocumentId" uuid, "documentType" text, "documentKey" text, "documentNumber" text,
        series text, "issuedAt" date, competence text, "issuerCnpj" text, "recipientCnpj" text,
        "grossAmountCents" bigint, "taxAmountCents" bigint, "contentHash" text, "normalizedPayload" jsonb
      )`, [tenantId, batchId, establishmentId, userId, JSON.stringify(chunk)]);
    if (result.rowCount !== chunk.length) throw new Error('Gravação incompleta do lote fiscal.');
  }
}
