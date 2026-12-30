type Cents = string | number;
type Database = { query(sql: string, values: unknown[]): Promise<{ rowCount: number | null }> };
export interface RunItem { employeeId: string; result: unknown; grossCents: Cents; deductionsCents: Cents; netCents: Cents }
export interface JournalLine { accountCode: string; description?: string | null; debitCents: Cents; creditCents: Cents; documentReference?: string | null }

// The caller owns the tenant transaction. A partial insert undoes everything.
async function insertAll(db: Database, sql: string, scope: unknown[], rows: unknown[]) {
  if (!rows.length) return;
  const result = await db.query(sql, [...scope, JSON.stringify(rows)]);
  if (result.rowCount !== rows.length) throw new Error('Incomplete insert.');
}

export function insertRunItems(db: Database, tenantId: string, runId: string, items: RunItem[]) {
  return insertAll(db, `INSERT INTO payroll.run_items(tenant_id,payroll_run_id,employee_id,result_payload,gross_cents,deductions_cents,net_cents)
    SELECT $1,$2,i."employeeId",i.result,i."grossCents",i."deductionsCents",i."netCents"
    FROM jsonb_to_recordset($3::jsonb) AS i("employeeId" uuid,result jsonb,"grossCents" bigint,"deductionsCents" bigint,"netCents" bigint)`, [tenantId, runId], items);
}

export function insertJournalLines(db: Database, tenantId: string, entryId: string, lines: JournalLine[]) {
  return insertAll(db, `INSERT INTO accounting.journal_lines(tenant_id,journal_entry_id,line_number,account_code,description,debit_cents,credit_cents,document_reference)
    SELECT $1,$2,l."lineNumber",l."accountCode",l.description,l."debitCents",l."creditCents",l."documentReference"
    FROM jsonb_to_recordset($3::jsonb) AS l("lineNumber" int,"accountCode" text,description text,"debitCents" bigint,"creditCents" bigint,"documentReference" text)`,
    [tenantId, entryId], lines.map((line, index) => ({ ...line, lineNumber: index + 1 })));
}
