// Bind tenant ID and optional establishment ID in this order.
export const bpoSummary = `SELECT pay.*,rec.*,
      (SELECT count(*)::int FROM expansion.bpo_bank_transactions t JOIN expansion.bpo_bank_accounts a
        ON a.tenant_id=t.tenant_id AND a.id=t.bank_account_id
        WHERE t.tenant_id=$1 AND ($2::uuid IS NULL OR a.establishment_id=$2) AND t.status='unmatched') AS "unmatchedTransactions",
      (SELECT count(*)::int FROM expansion.bpo_payment_batches b WHERE b.tenant_id=$1
        AND ($2::uuid IS NULL OR b.establishment_id=$2) AND b.status='pending_approval') AS "batchesAwaitingApproval"
      FROM (
        SELECT count(*)::int AS "openPayables", coalesce(sum(amount_cents-amount_paid_cents),0)::text AS "payableBalanceCents"
        FROM expansion.bpo_payables WHERE tenant_id=$1 AND ($2::uuid IS NULL OR establishment_id=$2)
          AND status NOT IN ('paid','cancelled','rejected')
      ) pay CROSS JOIN (
        SELECT count(*)::int AS "openReceivables", coalesce(sum(amount_cents-amount_received_cents),0)::text AS "receivableBalanceCents"
        FROM expansion.bpo_receivables WHERE tenant_id=$1 AND ($2::uuid IS NULL OR establishment_id=$2)
          AND status NOT IN ('received','cancelled')
      ) rec`;
