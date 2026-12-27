import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import { titleOf, kindBySlug, label } from '../../../lib/kinds.ts';
import type { EvidenceSet, Listed, ListedRecord, Test } from '../../../lib/types.ts';
import { RoleNote } from '../../../components/work-roles.tsx';
import { startTest, submitEvidence } from '../../actions.ts';

export default async function Tests() {
  const [tests, sets, protocols, outputs] = await Promise.all([get<ListedRecord<Test>[]>('tests'), get<EvidenceSet[]>('evidence-approvals'), get<Listed[]>('protocols'), get<Listed[]>('design-outputs')]);
  const signed = tests.filter((t) => t.latest.status === 'complete'), released = protocols.filter((p) => p.released), result = (t: ListedRecord) => t.latest.facts.find((f) => f.label === 'Overall result')?.value;
  return (
    <>
      <h1>Tests</h1>
      <section className="scroll">
        {tests.length === 0 ? <p className="soft">No tests yet.</p> : (
          <table><thead><tr><th>Number</th><th>Protocol</th><th>Tested item</th><th>Result</th><th>Status</th></tr></thead>
            <tbody>{tests.map((t) => <tr key={t.record.id}><td><Link href={`/quality-records/${t.record.id}`}>{t.record.key}</Link></td><td>{t.latest.content.protocolLabel}</td><td>{t.latest.content.outputLabel}</td><td>{result(t)}</td><td><Badge code={t.record.cancelledAt ? 'cancelled' : t.latest.status} /></td></tr>)}</tbody></table>
        )}
      </section>
      <section>
        <h2>Start a test</h2>
        <RoleNote needs="tester" />
        {released.length === 0 ? <p className="soft">A protocol must be released first.</p> : (
          <ActionForm action={startTest} submit="Start test">
            <p className="soft">You become the tester. The protocol, its limits and the tested item are fixed from now on.</p>
            <div className="field"><label htmlFor="protocolItemId">Protocol</label><select id="protocolItemId" name="protocolItemId" required><option value="">Choose…</option>{released.map((p) => <option key={p.item.id} value={p.item.id}>{p.item.key} {p.released!.label}: {titleOf(kindBySlug('protocols'), p.released!.content)}</option>)}</select></div>
            <div className="field"><label htmlFor="outputRevisionId">Tested item</label><select id="outputRevisionId" name="outputRevisionId" required><option value="">Choose…</option>{outputs.flatMap((o) => [o.open, o.released].flatMap((r) => (r ? [<option key={r.id} value={r.id}>{o.item.key} {r.label} ({label(r.status).toLowerCase()}): {String(r.content.title)}</option>] : [])))}</select></div>
          </ActionForm>
        )}
      </section>
      <section>
        <h2>Approvals</h2>
        {sets.length === 0 ? <p className="soft">None yet.</p> : <ul>{sets.map((s) => <li key={s.id}><Link href={`/evidence-approvals/${s.id}`}>{s.key} {s.title}</Link> <Badge code={s.status} /></li>)}</ul>}
        {signed.length > 0 && (
          <details><summary>Send tests for approval</summary>
            <ActionForm action={submitEvidence} submit="Send for approval">
              <div className="field"><label htmlFor="set-title">Title</label><input id="set-title" name="title" required /></div>
              <fieldset><legend>Signed tests</legend><div className="choices">{signed.map((t) => <label key={t.record.id}><input type="checkbox" name="recordIds" value={t.record.id} /> {t.record.key} {t.latest.content.protocolLabel}: {result(t)}</label>)}</div></fieldset>
            </ActionForm></details>
        )}
      </section>
    </>
  );
}
