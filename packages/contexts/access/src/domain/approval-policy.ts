/**
 * The approval matrix and independence rules (ADR-010, ADR-013, ADR-036). Pure rules, kept in one place because
 * quality lead confirmation is still open (OD-4). See docs/domain/roles-and-permissions.md.
 */
export const approvalFunctions = ['engineering', 'quality', 'risk', 'regulatory'] as const;
export type ApprovalFunction = (typeof approvalFunctions)[number];

export type PackageFacts = { kind: 'baseline' | 'administrative' | 'settings' | 'change' | 'evidence'; path: 'minor' | 'major' | null; approvalClasses: string[]; authors: string[]; /** Only for the release of a major change (IND-9). */ workers?: string[] };
export type GivenApproval = { userId: string; approvalFunction: string };
export type PolicyProblem = { kind: 'missing' | 'independence'; text: string };

export function requiredApprovals(facts: PackageFacts): ApprovalFunction[] {
  if (facts.kind === 'evidence') return ['engineering', 'quality'];
  const classes = facts.approvalClasses, lead: ApprovalFunction[] = classes.includes('market') ? ['regulatory'] : [];
  // The matrix covers every revision of the Risk Plan, so this comes before the package kind.
  if (classes.includes('risk_plan')) return ['engineering', 'quality', 'risk', ...lead];
  if (facts.kind === 'administrative' || facts.kind === 'settings') return ['quality'];
  if (facts.kind === 'baseline' && lead.length && classes.every((c) => c === 'market')) return ['quality', 'regulatory'];
  const protocolsOnly = classes.length > 0 && classes.every((c) => c === 'protocol');
  if (protocolsOnly) return ['engineering', 'quality'];
  const risk = facts.path === 'major' || (facts.kind === 'baseline' && classes.includes('risk'));
  return ['engineering', 'quality', ...(risk ? ['risk' as const] : []), ...lead];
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
    if (by('regulatory') && by('regulatory') === by('quality')) independence('Quality and the Regulatory Lead must be different people (IND-8)');
    // Judged only when every approval is present: a later approver may still be independent.
    if (missing.length === 0 && required.every((f) => facts.authors.includes(by(f)!))) independence(facts.kind === 'evidence' ? 'at least one approver must not have performed the test (IND-3)' : 'at least one approver must not be an author (IND-2)');
    if (missing.length === 0 && facts.workers && required.every((f) => facts.workers!.includes(by(f)!))) independence('at least one approver of a major change must have written none of its records and performed none of its tests (IND-9)');
  }
  return problems;
}
