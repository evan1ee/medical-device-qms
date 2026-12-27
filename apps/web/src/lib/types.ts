export type Value = string | number | boolean | null | string[] | number[] | MappingEntry[] | TemplateBlock[] | DocumentText[] | BomLine[] | ProductMarket[] | Requirement[] | MarketAnswer[] | Procedure['sections'] | Procedure['questions'] | Procedure['activities'];
/** What one old FMEA rating corresponds to on the current scales. */
export type MappingEntry = { rating: string; old: string; scale: string; level: number };
export type BomLine = { partItemId: string; quantity: string; unit: string; note: string };
export type RuleTest = { type: 'always' } | { type: 'changes' | 'next_to'; kinds: string[] } | { type: 'yes'; question: string };
export type ActivityRule = { id: string; title: string; when: { match: 'any' | 'all'; tests: RuleTest[] }; personDecides: boolean; role: string; evidence: string; approvals: string; completion: string; section: string; dependsOn: string[] };
export type Procedure = { sections: { number: string; title: string; text: string }[]; questions: { id: string; text: string }[]; activities: ActivityRule[] };
export type OldRating = { rating: string; old: string; lines: number };
export type Fact = { label: string; value: string };
export type Content = Record<string, Value>;
export type Revision = { id: string; number: number; label: string; status: string; contentHash: string; releasedAt: string | null; content: Content; facts: Fact[] };
export type Item = { id: string; key: string; type: string; heldByPackageId: string | null };
export type Listed = { item: Item; oldNumber: string | null; released: Revision | null; open: Revision | null };
export type History = { item: Item; revisions: (Revision & { source: Source | null })[] };
export type Source = { importId: string; importKey: string; sheet: string; row: number; oldNumber: string; document: string; documentRevision: string; place: string; oldRatings: { severity: string; occurrence: string; detection: string; rpn: string } | null; changed: boolean };
export type Import = { id: string; key: string; fileName: string; authorIds: string[]; importedBy: string; importedAt: string; undoneBy: string | null; undoneAt: string | null; undoReason: string | null; unchecked: boolean };
export type ImportView = Import & { records: { itemId: string; key: string; type: string; status: string; source: Source }[] };
/** An error in an import file, or in an answer from an AI assistant. */
export type Problem = { message: string } & ({ sheet: string; row: number | null } | { suggestion: number | null });
export type Preview = {
  hash: string | null; problems: Problem[]; existing: { itemId: string; key: string; title: string; label: string; status: string; usedBy: { sheet: string; row: number }[] }[];
  records: {
    sheet: string; row: number; oldNumber: string; title: string; source: { document: string; documentRevision: string; place: string };
    fields: { key: string; title: string; cell: string; written: string; value: string; conversion: string | null }[];
    links: { title: string; to: { from: 'file'; sheet: string; row: number; number: string; title: string } | { from: 'system'; key: string; title: string } }[];
  }[];
};
type Seen = { revisionId: string; hash: string };
export type LinkState = 'current' | 'awaiting_release' | 'suspect';
export type Link = { id: string; type: string; dependentRevisionId: string; dependentItemId: string; dependentKey: string; dependentStatus: string; upstreamItemId: string; upstreamKey: string; state: LinkState; rationale: string | null; lastAssessment: Seen | null; upstreamReleased: Seen | null; upstreamOpen: Seen | null };
export type AuditEntry = { id: string; at: string; actorName: string; action: string; reason: string | null };
export type PackageSummary = { id: string; number: number; kind: string; path: string | null; title: string; status: string; changeRequestRef: string | null; changeRequestId: string | null; createdBy: string };
export type Entry = { action: 'release' | 'withdraw'; reason: string | null; itemId: string; key: string; type: string; revisionId: string; label: string; content: Content; facts: Fact[]; previous: { label: string; content: Content } | null; links: Link[]; evidence: EvidenceLink[]; source: Source | null };
export type Signature = { id: string; signerName: string; actingForName: string | null; meaning: string; approvalFunction: string | null; signedAt: string; counts: boolean };
export type PackageView = PackageSummary & { round: number; manifestHash: string; entries: Entry[]; authors: string[]; /** Everyone who worked on the major change that this package releases. */ workers: string[] | null; requiredApprovals: string[]; signatures: Signature[]; problems: string[] };
export type WorkRole = 'contributor' | 'tester';
export type Me = { id: string; name: string; approvalFunctions: string[]; workRoles: WorkRole[]; regulatoryLead: boolean; /** In the approver list for Quality and no IT Admin. */ givesAppKeys: boolean; testInstallation: boolean; systemAdministrator: boolean; malwareScanning: boolean; company: string | null; version: string };
export type Account = { id: string; username: string; name: string; systemAdministrator: boolean; active: boolean; mustChangePassword: boolean; locked: boolean; pausedUntil: string | null; appSet: boolean; functions: { approvalFunction: string; capacity: string }[] };
export type AccountStep = { id: string; at: string; actorName: string; action: string; reason: string | null };
export type Person = { id: string; name: string; active: boolean };

export type Answer = 'yes' | 'no' | 'not_sure';
export type Answers = { settings: Answer; administrative: Answer; major: Answer[] };
export type Questions = { settings: string; administrative: string; major: string[] };
export type FollowUpAction = { id: string; text: string; ownerId: string; dueOn: string };
export type RequestSummary = { id: string; key: string; title: string; status: string; path: string | null; minimumPath: string; /** Null until a person submits what an agent prepared. */ submittedBy: string | null; preparedByName: string | null; assignmentId: string | null; plannedOn: string | null; submittedAt: string; plan: string | null; released: boolean; replayOf: string; closed: boolean; openActions: FollowUpAction[]; urgent: boolean };
export type VersionChange = { itemId: string; key: string; type: string; content: Content; from: string | null; to: string | null; state: 'released' | 'draft' | 'planned'; note: string };
export type RegisterEntry = RequestSummary & { description: string; reason: string; mergedInto: { id: string; key: string } | null; versions: VersionChange[] };
export type RequestView = Omit<RequestSummary, 'plan' | 'closed' | 'openActions'> & {
  actions: (FollowUpAction & { planned: boolean; finished: { outcome: string; byName: string; at: string } | null })[]; actionsHash: string; closed: { note: string; byName: string; actingForName: string | null; at: string } | null;
  description: string; reason: string; origin: string; questionsRevisionId: string; answers: Answers; hash: string; questions: Questions; questionsCurrent: boolean; allowedPaths: string[]; mayOpenPackage: boolean; needsPlan: boolean; mayReturn: boolean; plan: { itemId: string; key: string; approved: boolean; open: boolean } | null; drafts: { itemId: string; key: string }[];
  answersReason: string; responsibleId: string | null; affected: { itemId: string; revisionId: string; key: string; type: string; label: string; content: Content; changes: boolean; note: string; changed: boolean; nextLabel: string | null }[];
  mergedInto: { id: string; key: string; title: string } | null; merged: { id: string; key: string; title: string }[]; packages: { id: string; number: number; title: string; status: string }[];
  urgent: { requestKey: string; safetyCase: string; reason: string; decidedBy: string; actingForName: string | null; decidedAt: string }[];
  decisions: { id: number; decision: string; path: string | null; reason: string; safetyCase: string | null; decidedBy: string; actingForName: string | null; decidedAt: string }[];
};
export type AuditPackage = { id: string; sha256: string; size: number; files: number; closed: boolean; madeByName: string; madeAt: string };
export type Impact = { itemId: string; revisionId: string; key: string; label: string; changes: boolean; note: string };
/** A market with the ways to it, and the part of it that a change needs. */
export type Market = { code: string; name: string; authority: string; laterReport: boolean };
export type MarketProfile = Market & { law: string; paths: { deviceClass: string; route: string; name: string }[] };
export type ProductMarket = { market: string; deviceClass: string; route: string };
export type Requirement = { code: string; title: string; citation: string; topic: string; shows: string; classes: string[]; routes: string[] };
export type MarketRequirements = { market: string; checkedAgainst: string; lines: Requirement[] };
type UsedRecord = { kind: 'item' | 'record'; id: string; key: string; version: string; label: string };
export type MarketAnswer = { code: string; applies: '' | 'yes' | 'no'; note: string; evidence: UsedRecord[] };
export type MarketFile = { productItemId: string; market: string; requirementsRevisionId: string; lines: MarketAnswer[] };
type LineState = 'open' | 'shown' | 'not_applicable' | 'gap';
export type FileView = {
  item: Item; revision: { id: string; label: string; status: string; contentHash: string }; productItemId: string; market: { code: string; name: string; law: string }; path: string | null; newRequirements: boolean; problems: string[];
  rows: { requirement: Requirement; applies: MarketAnswer['applies']; note: string; state: LineState; problem: string | null; changed: boolean; evidence: (UsedRecord & { state: string; problem: string; choices: { version: string; label: string }[] })[]; elsewhere: UsedRecord[] }[];
  nearby: Record<string, { key: string; name: string; version: string; label: string }[]>;
};
export type Readiness = { itemId: string; key: string; name: string; markets: { market: string; name: string; path: string | null; requirements: { itemId: string; key: string; label: string } | null; counts: Record<LineState, number>; file: { itemId: string; key: string; label: string; status: string; released: boolean; problems: number } | null }[] };
export type MarketView = { market: string; view: string; reason: string };
export type MarketDecision = { market: string; report: 'none' | 'before' | 'after'; reason: string; answer: string; later: { dueOn: string } | null };
/** Before several markets, a plan and a decision held one answer about the EU notified body. */
export const viewsOf = (f: NonNullable<Plan['firstView']>): MarketView[] => f.views ?? [{ market: 'EU', view: f.view!, reason: f.reason! }];
export const decisionsOf = (b: NonNullable<ReleaseDecision['bodyDecision']>): MarketDecision[] => b.markets ?? [{ market: 'EU', report: b.needed ? 'before' : 'none', reason: b.reason!, answer: b.answer!, later: null }];
export type Plan = { changeRequestId: string; goal: string; risk: string; tests: string; basis: { decisionId: number; requests: string[] }; impacts: Impact[]; actions: FollowUpAction[]; firstView: { views?: MarketView[]; view?: string; reason?: string; name: string; actingForName: string | null } | null };
export type EvidenceReview = { results: string; controls: string; residualRisk: string; records: { itemId: string; revisionId: string; key: string; label: string; action: 'release' | 'withdraw' }[]; tests: { recordId: string; key: string; note: string }[] };
export type OldPart = { effect: '' | 'none' | 'affected'; note: string };
export type Effectivity = { start: { from: '' | 'release' | 'date' | 'lot' | 'condition'; value: string }; stock: OldPart; inWork: OldPart; inField: OldPart };
export type ReleaseDecision = Effectivity & { bodyDecision: { markets?: MarketDecision[]; needed?: boolean; reason?: string; answer?: string; name: string; actingForName: string | null; seenHash: string } | null };
type OfChange<C> = { item: Listed['item']; revision: { id: string; label: string; status: string; contentHash: string }; content: C; problems: string[] };
export type ReleaseView = {
  state: { planRevisionId: string | null; records: EvidenceReview['records']; missing: string[]; tests: { recordId: string; key: string; problems: string[]; edited: string[] }[] };
  stateHash: string; seenHash: string; markets: Market[]; review: OfChange<EvidenceReview> | null; decision: OfChange<ReleaseDecision> | null; released: boolean; gate2Problems: string[];
};
export type ItemChange = { holder: { id: string; key: string; title: string } | null; effectivity: (Effectivity & { changeRequestId: string; changeRequestRef: string }) | null };
export type PlanRow = { itemId: string; key: string; type: string; decided: Impact | null; current: { revisionId: string; label: string } | null; because: string[] };
export type PlanView = { item: Listed['item']; revision: { id: string; label: string; status: string; contentHash: string }; content: Plan; rows: PlanRow[]; markets: Market[]; firstViewCurrent: boolean; approved: boolean; problems: string[] };
export type Drawing = { fileId: string | null; cadFileIds: string[]; madeFromCad: boolean };
export type ExpiredFile = { itemId: string; key: string; label: string; title: string; validUntil: string; openLabel: string | null };
export type FileKind = 'cad' | 'pdf' | 'other';
export type EvidenceFile = { id: string; key: string; kind: FileKind; name: string; size: number; sha256: string; description: string; origin: string; replacesFileId: string | null; replacementReason: string | null; uploadedAt: string; unchecked: boolean };
export type FileBlock = {
  id: string; file: { kind: 'evidence' | 'import'; id: string; key: string; name: string }; finding: string; foundAt: string;
  lifted: { by: string; at: string; reason: string } | null; usedBy: { kind: 'item' | 'record'; id: string; key: string; label: string; status: string }[];
};
export type NightlyRun = { lastRun: { finishedAt: string; jobs: { job: string; ok: boolean; message: string }[] } | null; overdue: boolean };
export type FileBlocks = { blocks: FileBlock[]; lastCheck: { checkedAt: string; files: number; clean: number; scanned: boolean; problems: string[] } | null; overdue: boolean };
export type QualityRecord = { id: string; type: string; key: string; createdBy: string; createdAt: string; cancelledAt: string | null; cancelReason: string | null };
export type Version<C = unknown> = { id: string; number: number; status: 'open' | 'complete'; contentHash: string; correctionReason: string | null; completedAt: string | null; content: C; facts: Fact[]; signatures: Signature[] };
export type ListedRecord<C = unknown> = { record: QualityRecord; latest: Version<C> };
export type EvidenceLink = { id: string; dependentRevisionId: string; dependentItemId: string; dependentKey: string; recordId: string; recordKey: string; currentHash: string; state: 'current' | 'suspect'; reasons: string[]; rationale: string | null };
export type RecordView = { record: QualityRecord; versions: Version[]; meaning: string; problems: string[]; evidence: null | { approved: boolean; evidenceHash: string; problems: string[]; limits: string[]; usedBy: EvidenceLink[] } };
export type EvidenceSet = { id: string; key: string; title: string; status: string; manifestHash: string; returnReason: string | null };
type Shown = { record: QualityRecord; version: Version };
export type EvidenceSetView = EvidenceSet & { entries: (Shown & { related: Shown[]; unchanged: boolean })[]; performers: string[]; requiredApprovals: string[]; signatures: Signature[] };
export type Test = {
  protocolItemId: string; protocolLabel: string; outputItemId: string; outputLabel: string; testerId: string; testedOn: string | null; samples: string; notes: string; fileIds: string[]; changedFailures: string[];
  checks: { itemId: string; key: string; statement: string; criterion: string; lower: string | null; upper: string | null; unit: string }[];
  equipment: { name: string; calibrationDue: string | null; note: string }[]; results: { sample: string; entries: { value: string | null; observation: string; result: string }[] }[];
};
export type Deviation = { testId: string; description: string; assessment: string; disposition: string; fileIds: string[] };
export type Review = {
  productItemId: string; title: string; heldOn: string | null; scope: string; guests: string; decisions: string; fileIds: string[]; reviewed: { itemId: string; revisionId: string; key: string; label: string }[];
  participants: { userId: string; role: string }[]; actions: { id: string; text: string; ownerId: string; dueOn: string | null; blocking: boolean }[];
};
export type ReviewAction = Review['actions'][number] & { reviewId: string; reviewKey: string; closed: { outcome: string; byName: string; at: string } | null };
export type ReviewedRecord = { itemId: string; revisionId: string; key: string; label: string; type: string; content: Content; currentContent: Content; currentHash: string; changed: boolean; accepted: boolean; confirmation: { rationale: string; byName: string; at: string } | null };

/** Authored text in parts, and what a template and a document consist of. */
export type Run = { text: string; bold: boolean; italic: boolean } | { record: string };
export type TextBlock = { type: 'paragraph'; runs: Run[] } | { type: 'list'; numbered: boolean; items: Run[][] } | { type: 'picture'; fileId: string; caption: string };
export type Place = { id: string; type: 'text'; label: string; help: string; required: boolean };
export type TemplateBlock = { id: string; type: 'heading'; text: string; level: 1 | 2 } | { id: string; type: 'fixed'; content: TextBlock[] } | { id: string; type: 'table'; table: string } | Place;
export type DocumentText = { blockId: string; label: string; content: TextBlock[] };
export type Outdated = { itemId: string; revisionId: string; key: string; label: string; title: string; changes: number; openLabel: string | null };
export type Updates = {
  outdated: boolean; basedOn: string; decisions: { id: string; reason: string; decidedBy: string; decidedAt: string }[];
  changes: { place: string; record: string; kind: 'added' | 'removed' | 'changed'; details: { name: string; before: string; after: string }[] }[];
};
export type Outline = {
  /** The PDF fixed at submission. Null for a draft. */
  frozen: { packageId: string; sha256: string } | null;
  template: { revisionId: string; name: string }; newer: { revisionId: string; label: string } | null;
  parts: ({ type: 'heading'; level: 1 | 2; number: string; text: string } | { type: 'text'; content: TextBlock[] } | { type: 'missing'; label: string } | { type: 'table'; name: string; columns: { title: string; width: number }[]; rows: string[][] })[];
  places: (Place & { content: TextBlock[] })[]; leftover: DocumentText[];
};

export type Fields = Record<string, string | null>;
export type AgentTaskSummary = { id: string; key: string; type: string; status: string; productItemId: string | null; changeRequestId: string | null; goal: string; createdByName: string; createdAt: string; suggestions: number; decided: number };
export type SuggestedDecision = { decision: string; reason: string; reassessment: string; checkedUnsourced: boolean; content: Fields | null; itemId: string | null; byName: string; at: string };
export type Suggestion = {
  number: number; kind: string; target: string | null; targetItemId: string | null; writesTo: string | null; content: Fields; claims: { about: string[]; text: string; source: string | null }[]; assumptions: string[];
  unsourced: boolean; before: Fields | null; now: Fields | null; result: Fields; outdated: string[]; basis: string; blocked: string | null; decision: SuggestedDecision | null; about: { key: string; itemId: string }[]; solution: Solution | null;
};
export type Solution = { note: string; byName: string; at: string };
export type Gap = { taskId: string; taskKey: string; suggestion: number; productItemId: string; gap: string; reason: string; about: { key: string; itemId: string }[]; outdated: string[]; byName: string; at: string; solution: Solution | null };
export type AgentTask = Omit<AgentTaskSummary, 'suggestions' | 'decided'> & {
  snapshot: { goal: string; notes: string; answers: { question: string; answer: string }[]; instructions: { id: string; revision: string; text: string }; records: { id: string; kind: string; revision: string; status: string; content: Fields }[]; mayRevise: string[];
    firstAssessment?: { plan: string; requests: { id: string; title: string; description: string; reason: string }[]; decided: { record: string; decision: string; note: string }[] }; links?: { from: string; relation: string; to: string; state?: string; rationale?: string }[]; knownGaps?: { records: string[]; gap: string; decision: string; reason: string }[] };
  snapshotHash: string; records: { key: string; itemId: string; changed: boolean }[]; continues: { id: string; key: string } | null; continuedBy: { id: string; key: string }[]; issuedByName: string | null; issuedAt: string | null;
  proposal: { agent: string; model: string; extraSources: string[]; openQuestions: string[]; receivedVia: string; receivedByName: string; receivedAt: string } | null; directConnection: boolean; agentKey: { madeByName: string; expiresAt: string } | null; suggestions: Suggestion[];
};
export type Help = { id: string; revisionId: string; tool: string; use: string; byName: string; at: string; task: { id: string; key: string; suggestion: number; edited: boolean } | null; assignment?: { id: string; key: string; number: number; edited: boolean } };

/** Quality work handed to an external agent. */
export type AssignmentSummary = { id: string; key: string; objective: string; productItemId: string; status: string; requestedByName: string; requestedAt: string; change: { id: string; key: string; status: string } | null; prepared: number; decided: number; openQuestions: number };
export type PreparedRecord = {
  number: number; kind: string; name: string; target: { key: string; itemId: string } | null; content: Fields; before: Fields | null; now: Fields | null; result: Fields; claims: Suggestion['claims']; assumptions: string[]; unsourced: boolean; preparedByName: string; preparedAt: string;
  outdated: string[]; basis: string; blocked: string | null; replacedBy: number | null; decision: { decision: string; reason: string; reassessment: string; content: Fields | null; itemId: string | null; recordId: string | null; byName: string; at: string } | null; sources: { key: string; label: string; itemId: string }[];
};
export type Assignment = Omit<AssignmentSummary, 'prepared' | 'decided' | 'openQuestions'> & {
  firstAssessment: string; directConnection: boolean; agentKey: { madeByName: string; expiresAt: string } | null; prepared: PreparedRecord[];
  questions: { number: number; question: string; reason: string; answer: string | null; answeredByName: string | null; answeredAt: string | null }[]; reviews: { number: number; decision: string; note: string; decidedByName: string; decidedAt: string }[];
  calls: { id: number; tool: string; input: unknown; outcome: string; message: string; reads: { key: string; label: string; itemId: string }[]; wrote: string[]; at: string }[];
  packableDrafts?: { itemId: string; revisionId: string; key: string }[];
};
export type Activity = { id: string; title: string; state: string; justification: string; source: { procedure: string; number: string; title: string; revision: string; section: string }; role: string; evidence: string; approvals: string; completion: string; dependsOn: string[]; decision: { applies: boolean; reason: string; name: string } | null };
export type Assessment = {
  applies: boolean; hash: string; problems: string[]; started: boolean; scope: { itemId: string; key: string; label: string }[]; next: { itemId: string; key: string; because: string }[]; activities: (Activity & { seen: string; byRule: string })[];
  procedures: { key: string; number: string; title: string; label: string; itemId: string; revisionId: string; questions: { id: string; text: string; answer: { answer: Answer; reason: string; by: string; name: string } | null }[] }[];
  confirmed: { number: number; byName: string; at: string; current: boolean; activities: Activity[]; outcomes: { activity: string; text: string; evidence: string[]; byName: string; at: string }[]; unfinished: string[] } | null; earlier: { number: number; byName: string; at: string }[];
};
export type DraftPdf = { id: string; kind: string; number: number; sha256: string; madeByName: string; madeAt: string };
export type RosterEntry = { userId: string; approvalFunction: 'engineering' | 'quality' | 'risk' | 'regulatory'; capacity: 'approver' | 'delegate' };
export type Delegation = { id: string; approvalFunction: RosterEntry['approvalFunction']; fromUserId: string; fromName: string; toUserId: string; toName: string; startsAt: string; endsAt: string; reason: string; revokedAt: string | null };
/** What Quality sees of all accounts: who has an app for sign-in codes, and the yearly check. */
export type People = {
  givesKeys: boolean; mayCheck: boolean; appNeeded: boolean; hash: string; due: boolean; lastCheck: { at: string; by: string; note: string; unchanged: boolean } | null;
  accounts: { id: string; username: string; name: string; active: boolean; systemAdministrator: boolean; app: 'set' | 'key given' | 'none'; workRoles: WorkRole[]; functions: { approvalFunction: string; capacity: string }[] }[];
};
export type Waiting = { about: 'package' | 'evidence' | 'record' | 'change' | 'assignment' | 'ai-task' | 'people'; id: string; page?: 'plan' | 'release'; key: string; title: string; todo: string; urgent?: true };

export type NumberType = 'part' | 'assembly' | 'tool' | 'packaging';
export const numberTypeNames: Record<NumberType, string> = { part: 'Part', assembly: 'Assembly', tool: 'Tool', packaging: 'Packaging' };
export type PartNumber = {
  id: string; number: string; type: NumberType; description: string; origin: 'assigned' | 'existing';
  addedByName: string; addedAt: string; withdrawnReason: string | null; usedBy: { itemId: string; key: string; productItemId: string }[];
};
export type Batch = {
  id: string; number: string; partNumberId: string; partNumber: string; description: string; producedOn: string; quantity: number;
  addedByName: string; addedAt: string; withdrawnReason: string | null;
};
export type Hit = { at: 'item' | 'record' | 'change' | 'package' | 'evidence' | 'file' | 'part_number' | 'batch'; id: string; key: string; kind: string; title: string; status: string; revision: string | null; place: { field: string; text: string } | null; exact: boolean };
export type ChainRow = {
  itemId: string; key: string; kind: string; title: string; status: string; revision: string; here: boolean; links: { relation: string; itemId: string; key: string; state: string | null }[];
  tests: { recordId: string; key: string; outcome: string; signed: boolean; approved: boolean; usable: boolean; earlier: boolean }[]; evidence: { recordId: string; key: string; state: string }[]; missing: string[];
};
