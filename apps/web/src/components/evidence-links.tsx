import Link from 'next/link';
import { addEvidence, assessEvidence, removeEvidence } from '../app/actions.ts';
import { get } from '../lib/api.ts';
import type { EvidenceLink, ListedRecord, RecordView, Revision, Test } from '../lib/types.ts';
import { ActionForm } from './action-form.tsx';
import { Badge, Reason } from './content.tsx';

type Usable = { id: string; text: string; hash: string };
/** Signed tests that are approved and can support a conclusion. */
export async function approvedTests(): Promise<Usable[]> {
  const tests = (await get<ListedRecord<Test>[]>('tests')).filter((t) => t.latest.status === 'complete');
  const views = await Promise.all(tests.map((t) => get<RecordView>(`records/${t.record.id}`)));
  return tests.flatMap((t, i) => { const e = views[i]!.evidence!; return e.approved && !e.limits.length ? [{ id: t.record.id, text: `${t.record.key}: ${t.latest.content.protocolLabel} on ${t.latest.content.outputLabel}`, hash: e.evidenceHash }] : []; });
}

export function EvidenceLinks({ revision, links, tests }: { revision: Revision; links: EvidenceLink[]; tests: Usable[] }) {
  const draft = revision.status === 'draft';
  return (
    <section>
      <h2>Tests that revision {revision.label} relies on</h2>
      {links.length === 0 && <p className="soft">None linked.</p>}
      {links.map((l) => (
        <div key={l.id} className="field">
          <span><Link href={`/quality-records/${l.recordId}`}>{l.recordKey}</Link> <Badge code={l.state} /> {l.rationale}</span>
          {l.reasons.length > 0 && <small>{l.reasons.join('; ')}</small>}
          {l.state === 'suspect' && revision.status !== 'in_review' && (
            <details open><summary>Check this evidence</summary><p className="soft">Read {l.recordKey} again first.</p>
              <ActionForm action={assessEvidence} submit="Confirm evidence" quiet hidden={{ linkId: l.id, evidenceHash: l.currentHash }}><Reason id={`evidence-${l.id}`} name="rationale" text="Why it still supports this" /></ActionForm></details>
          )}
          {draft && <details><summary>Remove this evidence</summary><ActionForm action={removeEvidence} submit="Remove evidence" quiet hidden={{ linkId: l.id }}><Reason id={`remove-${l.id}`} /></ActionForm></details>}
        </div>
      ))}
      {draft && (
        <details open={links.length === 0}>
          <summary>Add a test</summary>
          {tests.length === 0 ? <p className="soft">No approved, passed test yet.</p> : (
            <ActionForm action={addEvidence} submit="Add test" hidden={{ revisionId: revision.id }}>
              <div className="field"><label htmlFor="evidence">Approved test</label><select id="evidence" name="evidence" required><option value="">Choose…</option>{tests.map((t) => <option key={t.id} value={`${t.id}|${t.hash}`}>{t.text}</option>)}</select></div>
              <Reason id="evidence-rationale" name="rationale" text="Why it supports this" />
            </ActionForm>
          )}
        </details>
      )}
    </section>
  );
}
