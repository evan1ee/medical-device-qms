import type { ChangePath, Meaning, PackageKind } from '../domain/package.ts';
import type { Json } from '../domain/hash.ts';
import type { RecordMeaning } from '../domain/record.ts';
import type { Db, Tx } from '../infrastructure/unit-of-work.ts';

export type Fact = { label: string; value: string };

/** Implemented by each context for every item type it owns. The kernel never reads the content's meaning. */
export interface ItemTypeHandler {
  readonly type: string;
  /** Tells the approval policy which approvers this content needs. */
  readonly approvalClass: 'standard' | 'risk' | 'risk_plan' | 'protocol' | 'settings';
  /** Returns the complete controlled content of one revision. */
  loadContent(db: Db, revisionId: string): Promise<Json>;
  /** Copies content into a new draft revision. */
  copyContent(tx: Tx, fromRevisionId: string, toRevisionId: string): Promise<void>;
  /** Returns readable problems that block release. */
  releaseProblems(db: Db, revisionId: string): Promise<string[]>;
  /** Results calculated from the content and its links, shown to readers and signers. Never stored. */
  facts?(db: Db, revisionId: string): Promise<Fact[]>;
  /** Revisions of this type whose content refers to the item. Stops an item in use from being withdrawn. */
  referrers?(db: Db, itemId: string): Promise<string[]>;
  /** Evidence files this content relies on. A blocked one stops new approvals (FIL-3). */
  files?(db: Db, revisionId: string): Promise<string[]>;
  /** Optional work in the release transaction. An error cancels the whole release. */
  onRelease?(tx: Tx, revisionId: string): Promise<void>;
}

export type ApprovalFacts = {
  /** For evidence, the authors are the people who produced it (IND-3). */
  kind: PackageKind | 'evidence'; path: ChangePath | null; approvalClasses: string[]; authors: string[];
};
export type Approval = { userId: string; approvalFunction: string };

/** Implemented by each context for every type of quality record it owns. */
export interface RecordTypeHandler {
  readonly type: string;
  /** What a signature on this record means. */
  readonly meaning: RecordMeaning;
  loadContent(db: Db, versionId: string): Promise<Json>;
  copyContent(tx: Tx, fromVersionId: string, toVersionId: string): Promise<void>;
  /** Throws if this person may not write in the record. */
  mayWrite?(db: Db, versionId: string, userId: string): Promise<void>;
  /** Throws if the open record may not be cancelled. */
  mayCancel?(db: Db, versionId: string): Promise<void>;
  /** Readable problems that stop the record from being signed. */
  completionProblems(db: Db, versionId: string): Promise<string[]>;
  /** Throws if this person may not sign. */
  signer(db: Db, versionId: string, userId: string): Promise<{ actingFor: { id: string; name: string } | null }>;
  /** Whether these signatures complete the record. */
  isComplete(db: Db, versionId: string, signers: string[]): Promise<boolean>;
  facts?(db: Db, versionId: string): Promise<Fact[]>;
  /** Evidence files this record relies on. A blocked one stops new signatures (FIL-3). */
  files?(db: Db, versionId: string): Promise<string[]>;
  /** Present only if the record is approved as evidence. */
  evidence?: {
    /** Records that belong to this one and are judged with it. */
    related(db: Db, recordId: string): Promise<string[]>;
    /** Problems that stop approval. */
    problems(db: Db, recordId: string): Promise<string[]>;
    performers(db: Db, recordId: string): Promise<string[]>;
    /** Reasons why approved evidence still cannot support a conclusion. */
    limits(db: Db, recordId: string): Promise<string[]>;
  };
}

/** An approval already recorded, as checked again at release. */
export type GivenApproval = Approval & { actingForUserId: string | null; signedAt: Date };

export type ApprovalProblem = { kind: 'missing' | 'independence'; text: string };

/** Implemented by the Access context. */
export interface ApprovalPolicy {
  required(facts: ApprovalFacts): string[];
  /** Empty when the approvals are complete and independent. `missing` can still be solved by a further approval. */
  problems(facts: ApprovalFacts, approvals: Approval[]): ApprovalProblem[];
  /** Returns null if the user may not approve for this function today. */
  eligibility(db: Db, userId: string, approvalFunction: string): Promise<{ actingFor: { id: string; name: string } | null } | null>;
  /** Checked at release: problems with the authority behind signatures already given. */
  signatureProblems(db: Db, given: GivenApproval[]): Promise<string[]>;
  mayRelease(db: Db, userId: string): Promise<boolean>;
  mayReturn(db: Db, userId: string): Promise<boolean>;
}

/** `subjectId` is the package, record version or evidence set being signed. */
export type SigningIntent = { subjectId: string; manifestHash: string; meaning: Meaning; approvalFunction: string | null };

/** Implemented by the Access context. Uses up one confirmation, or throws (SIG-3). */
export interface IdentityConfirmations {
  consume(tx: Tx, token: string, intent: SigningIntent): Promise<void>;
}
