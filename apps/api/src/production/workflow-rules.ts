export const WORKFLOW_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  received: ['triage','cancelled'], triage: ['waiting_partner','waiting_approval','in_progress','cancelled'],
  waiting_partner: ['triage','cancelled'], waiting_approval: ['in_progress','cancelled'],
  in_progress: ['in_review','waiting_partner','cancelled'], in_review: ['correction','approved'],
  correction: ['in_progress','cancelled'], approved: ['delivered','in_progress'],
  delivered: ['completed'], completed: [], cancelled: []
};
export function canTransition(from:string,to:string):boolean {
  return Object.hasOwn(WORKFLOW_TRANSITIONS,from) && WORKFLOW_TRANSITIONS[from]?.includes(to) === true;
}
