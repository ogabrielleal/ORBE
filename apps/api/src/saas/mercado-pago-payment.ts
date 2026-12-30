export interface Attempt { status: string; provider_payment_id: string | null }
/** approve/refund: move the money. note: this card failed, but the same checkout still accepts another payment.
 * done: already booked. ignore: about another payment. review: a person has to look at it. */
export type PaymentStep = 'approve' | 'refund' | 'note' | 'done' | 'ignore' | 'review';

export function paymentStep(attempt: Attempt, payment: { id: string; status: string }): PaymentStep {
  const other = attempt.provider_payment_id !== null && attempt.provider_payment_id !== payment.id;
  if (payment.status === 'approved') {
    if (attempt.status === 'approved' && !other) return 'done';
    return attempt.status === 'pending' && !other ? 'approve' : 'review';
  }
  if (payment.status === 'refunded') {
    if (other) return 'ignore';
    return ['pending', 'approved', 'refunded'].includes(attempt.status) ? 'refund' : 'review';
  }
  if (attempt.status === 'pending') return 'note';
  return attempt.status === 'approved' && !other ? 'review' : 'ignore';
}
export const paymentStatus = (provider: string) => ({ approved: 'approved', rejected: 'rejected', cancelled: 'cancelled', refunded: 'refunded' } as Record<string, string>)[provider] ?? 'pending';
