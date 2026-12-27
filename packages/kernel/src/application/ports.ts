import type { ChangePath, Meaning, PackageKind } from '../domain/package.ts';
import type { Json } from '../domain/hash.ts';
import type { RecordMeaning } from '../domain/record.ts';
import type { Db, Tx } from '../infrastructure/unit-of-work.ts';

export type Fact = { label: string; value: string };
/** Tells the approval policy which approvers content needs. */
export type ApprovalClass = 'standard' | 'risk' | 'risk_plan' | 'protocol' | 'market' | 'settings';

/** What Quality lets a person do besides reading (ADR-036). */
export type WorkRole = 'contributor' | 'tester';
/** Implemented by the Access context. */
export interface WorkPermissions {
  /** Throws unless the person holds one of these roles. Setup and scheduled work pass. An agent never does (AIW-1). */
  ensure(by: Pick<Tx, 'db' | 'actor' | 'duty'>, ...roles: WorkRole[]): Promise<void>;
  holds(db: Db, userId: string, ...roles: WorkRole[]): Promise<boolean>;
}

/** Implemented by each context for every item type it owns. The kernel never reads the content's meaning. */
export interface ItemTypeHandler {
  readonly type: string;
  readonly approvalClass: ApprovalClass;
  /** Further classes, for content that shows other records and needs their approvers too. */
  shownClasses?(db: Db, revisionId: string): Promise<ApprovalClass[]>;
  loadContent(db: Db, revisionId: string): Promise<Json>;
  /** Reads the content of many revisions at once, on a view that remembers it. */
  preload?(db: Db, revisionIds: string[]): Promise<void>;
  copyContent(tx: Tx, fromRevisionId: string, toRevisionId: string): Promise<void>;
  releaseProblems(db: Db, revisionId: string): Promise<string[]>;
  /** Results calculated from the content and its links, shown to readers and signers. Never stored. */
  facts?(db: Db, revisionId: string): Promise<Fact[]>;
  /** Revisions of this type whose content refers to the item. Stops an item in use from being withdrawn. */
  referrers?(db: Db, itemId: string): Promise<string[]>;
  /** Items of this type that a change of another item may affect, although no link or field names it. The relation reads like "shows". */
  readonly affectedBy?: { relation: string; items(db: Db, itemId: string): Promise<string[]> };
  /** Evidence files this content relies on. A blocked one stops new approvals (FIL-3). */
  files?(db: Db, revisionId: string): Promise<string[]>;
  /** Plain text fields whose wording an administrative change may correct (CHG-7). Without any, nothing can be corrected that way. */
  readonly wording?: readonly string[];
  /** What a reader would find different, for content that shows other records. */
  shownDataChanged?(db: Db, previousId: string, revisionId: string): Promise<string[]>;
  /** Slow work before a package is submitted, outside any transaction, such as making a PDF. */
  prepare?(packageId: string, revisionId: string): Promise<unknown>;
  /** Fixes the prepared result while the package is submitted. Throws if the content changed in the meantime. */
  freeze?(tx: Tx, packageId: string, revisionId: string, prepared: unknown): Promise<void>;
  /** What was fixed at submission, or null for a draft. Signatures cover it. */
  frozen?(db: Db, revisionId: string): Promise<Json>;
  /** Optional work in the release transaction. An error cancels the whole release. */
  onRelease?(tx: Tx, revisionId: string): Promise<void>;
}

/** One exact revision that a document shows. `inForce` is false if it is neither released nor released together with the document. */
export type ShownRevision = { itemId: string; revisionId: string; key: string; label: string; inForce: boolean };
/** A table that documents show from controlled records (ADR-021). Its rule chooses the records; nobody can leave one out. */
export interface DocumentTable {
  readonly id: string;
  readonly name: string;
  readonly columns: { title: string; /** Percent. */ width: number }[];
  readonly wide: boolean;
  readonly approvalClass: ApprovalClass;
  /** Blocks release if the table has no rows. Null if it may be empty. */
  readonly whenEmpty: string | null;
  /** The records as they will be once this package is released. */
  rows(db: Db, of: { productItemId: string; packageId: string | null }): Promise<{ cells: string[]; shows: ShownRevision[]; problems?: string[] }[]>;
}

export type ApprovalFacts = {
  /** For evidence, the authors are the people who produced it (IND-3). */
  kind: PackageKind | 'evidence'; path: ChangePath | null; approvalClasses: string[]; authors: string[];
  /** Set only for the release of a major change: everyone who wrote or tested anything for the whole change (IND-9). */
  workers?: string[];
};
export type Approval = { userId: string; approvalFunction: string };

/** Implemented by each context for every type of quality record it owns. */
export interface RecordTypeHandler {
  readonly type: string;
  /** What a signature on this record means. */
  readonly meaning: RecordMeaning;
  /** Who writes this kind of record. One of these roles is enough. */
  readonly writtenBy: readonly WorkRole[];
  loadContent(db: Db, versionId: string): Promise<Json>;
  /** Reads many contents at once, so that loadContent finds them without a query. */
  preload(db: Db, versionIds: string[]): Promise<void>;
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
    /** The exact content it was made with, so that a change finds its tests. */
    madeWith(db: Db, recordId: string): Promise<{ revisionId: string; hash: string }[]>;
    /** Whether a later finished record took its place, such as a retest after a failure. */
    replaced(db: Db, recordId: string): Promise<boolean>;
  };
}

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
