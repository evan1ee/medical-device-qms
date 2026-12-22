/** What the API returns, as far as the screens use it. */
export type Value = string | number | boolean | null | string[] | number[];
export type Fact = { label: string; value: string };
export type Content = Record<string, Value>;
export type Revision = { id: string; number: number; label: string; status: string; contentHash: string; releasedAt: string | null; content: Content; facts: Fact[] };
export type Item = { id: string; key: string; type: string; heldByPackageId: string | null };
export type Listed = { item: Item; released: Revision | null; open: Revision | null };
export type History = { item: Item; revisions: Revision[] };
type Seen = { revisionId: string; hash: string };
export type LinkState = 'current' | 'awaiting_release' | 'suspect';
export type Link = { id: string; type: string; dependentRevisionId: string; dependentItemId: string; dependentKey: string; dependentStatus: string; upstreamItemId: string; upstreamKey: string; state: LinkState; rationale: string | null; lastAssessment: Seen | null; upstreamReleased: Seen | null; upstreamOpen: Seen | null };
export type AuditEntry = { id: string; at: string; actorName: string; action: string; reason: string | null };
export type PackageSummary = { id: string; number: number; kind: string; path: string | null; title: string; status: string; changeRequestRef: string | null; createdBy: string };
export type Entry = { action: 'release' | 'withdraw'; reason: string | null; itemId: string; key: string; type: string; revisionId: string; label: string; content: Content; facts: Fact[]; previous: { label: string; content: Content } | null; links: Link[] };
export type Signature = { id: string; signerName: string; actingForName: string | null; meaning: string; approvalFunction: string | null; signedAt: string; counts: boolean };
export type PackageView = PackageSummary & { round: number; manifestHash: string; entries: Entry[]; authors: string[]; requiredApprovals: string[]; signatures: Signature[]; problems: string[] };
export type Me = { id: string; name: string; approvalFunctions: string[] };
export type Person = { id: string; name: string; active: boolean };
