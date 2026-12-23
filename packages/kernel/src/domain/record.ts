/** What a signature on a quality record means. */
export type RecordMeaning = 'performed' | 'closed' | 'participated';
export type VersionStatus = 'open' | 'complete';
export type EvidenceSetStatus = 'in_review' | 'approved' | 'returned';

/** What decides whether evidence can still be relied on. */
export type EvidenceFacts = { assessedHash: string | null; currentHash: string; approved: boolean; limits: string[] };

/**
 * REL-5: a conclusion rests on evidence exactly as it was when a person last assessed it. Always calculated, so a correction,
 * a new deviation or a later failure cannot be missed.
 */
export function evidenceState(f: EvidenceFacts): { state: 'current' | 'suspect'; reasons: string[] } {
  const reasons = [...(f.approved ? [] : ['it is not approved as it is now']), ...(f.assessedHash === f.currentHash ? [] : ['it changed after it was last assessed']), ...f.limits];
  return { state: reasons.length ? 'suspect' : 'current', reasons };
}
