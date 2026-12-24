import type { Db } from '../infrastructure/unit-of-work.ts';
import type { Approval, ApprovalFacts, ApprovalPolicy } from './ports.ts';

export type OpenApproval = { approvalFunction: string; actingFor: string | null };

/** The approvals this person could give now, judged by the same policy that accepts the signature. */
export async function openApprovals(policy: ApprovalPolicy, db: Db, facts: ApprovalFacts, given: Approval[], userId: string): Promise<OpenApproval[]> {
  const open: OpenApproval[] = [];
  for (const approvalFunction of policy.required(facts)) {
    if (given.some((a) => a.approvalFunction === approvalFunction)) continue;
    const eligible = await policy.eligibility(db, userId, approvalFunction);
    if (!eligible || policy.problems(facts, [...given, { userId, approvalFunction }]).some((p) => p.kind === 'independence')) continue;
    open.push({ approvalFunction, actingFor: eligible.actingFor?.name ?? null });
  }
  return open;
}
