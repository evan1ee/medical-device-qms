import type { ApprovalFunction } from './approval-policy.ts';

export type RosterEntry = { userId: string; approvalFunction: ApprovalFunction; capacity: 'approver' | 'delegate' };

/** An approver roster must make every kind of approval possible. */
export function rosterProblems(entries: RosterEntry[]): string[] {
  const approvers = (f: ApprovalFunction) => entries.filter((e) => e.approvalFunction === f && e.capacity === 'approver').map((e) => e.userId);
  const problems: string[] = [];
  for (const f of ['engineering', 'quality', 'risk'] as const) if (approvers(f).length === 0) problems.push(`no approver for ${f}`);
  const pairs = approvers('engineering').some((e) => approvers('quality').some((q) => q !== e));
  if (problems.length === 0 && !pairs) problems.push('Engineering and Quality need two different people (IND-4)');
  return problems;
}
