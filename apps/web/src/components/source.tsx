import Link from 'next/link';
import type { Source } from '../lib/types.ts';

/** Where an imported record comes from, so an approver can compare it with the original. */
export function SourceView({ source }: { source: Source | null }) {
  if (!source) return null;
  const old = source.oldRatings;
  return (
    <div className="source">
      <p><b>Compare with the original:</b> {source.document}, revision {source.documentRevision}, {source.place}</p>
      <p>Old number {source.oldNumber}. Imported with <Link href={`/imports/${source.importId}`}>{source.importKey}</Link>, sheet {source.sheet}, row {source.row}.{source.changed && <> <b>Changed since the import.</b></>}</p>
      {old && <p className="exact">Old ratings, history only: {(['severity', 'occurrence', 'detection', 'rpn'] as const).filter((k) => old[k]).map((k) => `${k === 'rpn' ? 'RPN' : k} "${old[k]}"`).join(', ')}</p>}
    </div>
  );
}
