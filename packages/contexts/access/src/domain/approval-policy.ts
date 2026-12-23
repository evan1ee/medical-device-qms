/**
 * The approval matrix and independence rules (ADR-010, ADR-013). Pure rules, kept in one place because
 * quality lead confirmation is still open (OD-4). See docs/domain/roles-and-permissions.md.
 */
export const approvalFunctions = ['engineering', 'quality', 'risk'] as const;
export type ApprovalFunction = (typeof approvalFunctions)[number];

export type PackageFacts = { kind: 'baseline' | 'administrative' | 'settings' | 'change' | 'evidence'; path: 'minor' | 'major' | null; approvalClasses: string[]; authors: string[] };
export type GivenApproval = { userId: string; approvalFunction: string };
export type PolicyProblem = { kind: 'missing' | 'independence'; text: string };

export function requiredApprovals(facts: PackageFacts): ApprovalFunction[] {
  if (facts.kind === 'evidence') return ['engineering', 'quality'];
  const classes = facts.approvalClasses;
  // The matrix covers every revision of the Risk Plan, so this comes before the package kind.
  if (classes.includes('risk_plan')) return ['engineering', 'quality', 'risk'];
  if (facts.kind === 'administrative' || facts.kind === 'settings') return ['quality'];
  const protocolsOnly = classes.length > 0 && classes.every((c) => c === 'protocol');
  if (protocolsOnly) return ['engineering', 'quality'];
  const risk = facts.path === 'major' || (facts.kind === 'baseline' && classes.includes('risk'));
  return risk ? ['engineering', 'quality', 'risk'] : ['engineering', 'quality'];
}

export function approvalProblems(facts: PackageFacts, approvals: GivenApproval[]): PolicyProblem[] {
  const required = requiredApprovals(facts);
  const by = (f: ApprovalFunction) => approvals.find((a) => a.approvalFunction === f)?.userId;
  const problems: PolicyProblem[] = [];
  const missing = required.filter((f) => !by(f));
  for (const f of missing) problems.push({ kind: 'missing', text: `${f} approval is missing` });

  const independence = (text: string) => problems.push({ kind: 'independence', text });
  if (facts.kind === 'administrative' || facts.kind === 'settings') {
    if (approvals.some((a) => facts.authors.includes(a.userId))) independence('an author cannot approve an administrative change or setting (IND-6)');
  }
  if (required.length > 1) {
    if (by('engineering') && by('engineering') === by('quality')) independence('Engineering and Quality must be different people (IND-4)');
    // Judged only when every approval is present: a later approver may still be independent.
    if (missing.length === 0 && required.every((f) => facts.authors.includes(by(f)!))) independence(facts.kind === 'evidence' ? 'at least one approver must not have performed the test (IND-3)' : 'at least one approver must not be an author (IND-2)');
  }
  return problems;
}
