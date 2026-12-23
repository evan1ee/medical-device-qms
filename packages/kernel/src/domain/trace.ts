export type LinkState = 'current' | 'awaiting_release' | 'suspect';

export type UpstreamHashes = { released: string | null; draft: string | null };

/**
 * TRC-1, TRC-2: a link is judged by the content that was last assessed. The state is always calculated, never stored,
 * so it cannot be forgotten when the upstream item changes.
 */
export function linkState(lastAssessedHash: string | null, upstream: UpstreamHashes): LinkState {
  if (lastAssessedHash === null) return 'suspect';
  if (lastAssessedHash === upstream.released) return 'current';
  if (lastAssessedHash === upstream.draft) return 'awaiting_release';
  return 'suspect';
}
