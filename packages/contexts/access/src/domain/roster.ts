import { approvalFunctions, type ApprovalFunction } from './approval-policy.ts';

/** The Regulatory Lead is appointed like an approver, but records decisions and gives no approval signature (ADR-023). */
export const rosterFunctions = [...approvalFunctions, 'regulatory'] as const;
export type RosterFunction = (typeof rosterFunctions)[number];

export type RosterEntry = { userId: string; approvalFunction: RosterFunction; capacity: 'approver' | 'delegate' };

/** An approver roster must make every kind of approval possible. */
export function rosterProblems(entries: RosterEntry[]): string[] {
  const approvers = (f: ApprovalFunction) => entries.filter((e) => e.approvalFunction === f && e.capacity === 'approver').map((e) => e.userId);
  const problems: string[] = [];
  for (const f of ['engineering', 'quality', 'risk'] as const) if (approvers(f).length === 0) problems.push(`no approver for ${f}`);
  const pairs = approvers('engineering').some((e) => approvers('quality').some((q) => q !== e));
  if (problems.length === 0 && !pairs) problems.push('Engineering and Quality need two different people (IND-4)');
  return problems;
}
