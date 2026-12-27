import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { Badge, ContentView, Credentials, Reason } from '../../../../components/content.tsx';
import { DeviationFields, ReviewFields, TestFields, VersionView } from '../../../../components/records.tsx';
import { get } from '../../../../lib/api.ts';
import { kinds, recordName, time } from '../../../../lib/kinds.ts';
import { lookups } from '../../../../lib/lookup.ts';
import type { AuditEntry, Deviation, Listed, Me, Person, RecordView, Review, ReviewAction, ReviewedRecord, Test } from '../../../../lib/types.ts';
import { cancelRecord, closeAction, confirmChange, correctRecord, openDeviation, saveDeviation, saveReview, saveTest, signRecord } from '../../../actions.ts';
import { TraceChain } from '../../../../components/chain.tsx';
import { AuditTrail, Crumbs } from '../../../../components/page.tsx';

const statements: Record<string, string> = { performed: 'I performed this test, and this record is complete and correct.', closed: 'I have assessed this deviation and close it.', participated: 'I took part in this review, and this record is correct.' };

/** One test, deviation or design review. Signing is a separate step that shows the saved record, so a signature never covers unsaved entries. */
export default async function QualityRecordPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sign?: string }> }) {
  const [{ id }, { sign }] = await Promise.all([params, searchParams]);
  const [view, audit, names, people, me] = await Promise.all([get<RecordView>(`records/${id}`), get<AuditEntry[]>(`audit/record/${id}`), lookups(), get<Person[]>('users'), get<Me>('me')]);
  const { record, versions, evidence } = view, latest = versions[0]!, open = latest.status === 'open' && !record.cancelledAt, isTest = record.type === 'verification.test', isReview = record.type === 'design.review';
  const mayEdit = open && !(isTest && (latest.content as Test).testerId !== me.id), signing = open && sign === '1';
  const items = isReview && mayEdit && !signing ? await Promise.all(kinds.map((k) => get<Listed[]>(k.slug))) : [];
  const actions = isReview ? (await get<ReviewAction[]>('review-actions')).filter((a) => a.reviewId === id) : [];
  const changed = isReview && latest.status === 'complete' ? (await get<ReviewedRecord[]>(`design-reviews/${id}/reviewed-records`)).filter((x) => x.changed) : [];
  const edit = { versionId: latest.id, basedOn: latest.contentHash };

  const list: [string, string] = isTest ? ['/tests', 'Tests'] : isReview ? ['/reviews', 'Design reviews'] : ['/deviations', 'Deviations'];

  return (
    <>
      <Crumbs trail={[list]} />
      <h1>{recordName(record.type)} {record.key} <Badge code={record.cancelledAt ? 'cancelled' : latest.status} /></h1>
      {record.cancelledAt && <section className="problems">Cancelled: {record.cancelReason}</section>}
      {open && view.problems.length > 0 && <section className="problems"><h2>Before signing</h2><ul>{view.problems.map((x) => <li key={x}>{x[0]!.toUpperCase() + x.slice(1)}</li>)}</ul></section>}

      <section>
        {versions.length > 1 && <h2>Version {latest.number}</h2>}
        {mayEdit && !signing ? (
          <>
            {isTest && <p>{(latest.content as Test).protocolLabel} on {(latest.content as Test).outputLabel}</p>}
            {isTest && <ActionForm key={latest.contentHash} action={saveTest} submit="Save" keep hidden={edit}><TestFields t={latest.content as Test} names={names} /></ActionForm>}
            {record.type === 'verification.deviation' && <ActionForm key={latest.contentHash} action={saveDeviation} submit="Save" keep hidden={edit}><DeviationFields d={latest.content as Deviation} names={names} /></ActionForm>}
            {isReview && <ActionForm key={latest.contentHash} action={saveReview} submit="Save" keep hidden={edit}><ReviewFields r={latest.content as Review} names={names} people={people} items={items} /></ActionForm>}
            <dl className="after">{latest.facts.map((f) => <div key={f.label} className="fact"><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
          </>
        ) : <VersionView type={record.type} version={latest} names={names} people={people} />}
        {open && !signing && <p className="after"><Link className="button" href={`/quality-records/${id}?sign=1`}>Check and sign</Link></p>}
      </section>

      {signing && (
        <section>
          <h2>Sign</h2>
          <p>{statements[view.meaning]} Your signature covers exactly the record shown above. Enter your username and password again to sign.</p>
          <ActionForm action={signRecord} submit="Sign" hidden={{ recordId: id, versionId: latest.id, contentHash: latest.contentHash, meaning: view.meaning }}><Credentials /></ActionForm>
          <p className="after"><Link href={`/quality-records/${id}`}>Back to the record</Link></p>
        </section>
      )}

      {changed.map((x) => (
        <section key={x.revisionId} className={x.accepted ? '' : 'problems'}>
          <h2><Link href={`/items/${x.itemId}`}>{x.key}</Link> revision {x.label} changed after this review</h2>
          <ContentView type={x.type} content={x.currentContent} previous={x.content} names={names} />
          {x.confirmation ? <p>Confirmed by {x.confirmation.byName}, {time(x.confirmation.at)}: {x.confirmation.rationale}</p> : (
            <details open><summary>Confirm this change</summary>
              <p className="soft">For a participant who wrote none of the reviewed records. Confirm only if the change does nothing beyond the decisions of this review. Otherwise it needs a new review.</p>
              <ActionForm action={confirmChange} submit="Confirm change" quiet hidden={{ reviewId: id, revisionId: x.revisionId, contentHash: x.currentHash }}><Reason id={`confirm-${x.revisionId}`} name="rationale" text="Which decision it carries out" /></ActionForm></details>
          )}
        </section>
      ))}

      {actions.length > 0 && !signing && (
        <section>
          <h2>Actions</h2>
          {actions.map((a) => (
            <div key={a.id} className="field">
              <span>{a.text} ({people.find((p) => p.id === a.ownerId)?.name}{a.dueOn && `, due ${a.dueOn}`}{a.blocking && ', blocks release'})</span>
              {a.closed ? <small>Closed by {a.closed.byName}, {time(a.closed.at)}: {a.closed.outcome}</small> : <details><summary>Close this action</summary>{a.blocking && <p className="soft">An Engineering or Quality approver closes this, but not its owner.</p>}<ActionForm action={closeAction} submit="Close action" quiet hidden={{ reviewId: id, actionId: a.id }}><Reason id={`outcome-${a.id}`} name="outcome" text="What was done" /></ActionForm></details>}
            </div>
          ))}
        </section>
      )}

      {evidence && !record.cancelledAt && latest.status === 'complete' && (
        <section>
          <h2>Use as evidence</h2>
          <p>{evidence.approved ? 'Approved as evidence.' : <>Not approved as evidence. Send it for approval under <Link href="/tests">Tests</Link>.</>}</p>
          {[...evidence.problems, ...evidence.limits].length > 0 && <ul>{[...evidence.problems, ...evidence.limits].map((x) => <li key={x}>{x[0]!.toUpperCase() + x.slice(1)}</li>)}</ul>}
          {evidence.usedBy.length > 0 && <p>Used by {evidence.usedBy.map((l) => <span key={l.id}><Link href={`/items/${l.dependentItemId}`}>{l.dependentKey}</Link> <Badge code={l.state} /> </span>)}</p>}
        </section>
      )}
      {!isReview && !record.cancelledAt && !signing && <TraceChain of={`records/${id}`} />}
      {isTest && !record.cancelledAt && !signing && (
        <section><details><summary>Open a deviation</summary><p className="soft">For a failure, a missing result, equipment out of calibration or any other departure from the protocol.</p><ActionForm action={openDeviation} submit="Open deviation" hidden={{ testId: id }}><DeviationFields names={names} /></ActionForm></details></section>
      )}

      {!signing && (
        <section>
          <h2>History</h2>
          {versions.slice(1).map((v) => <details key={v.id}><summary>Version {v.number}</summary><VersionView type={record.type} version={v} names={names} people={people} /></details>)}
          <AuditTrail entries={audit} />
          {latest.status === 'complete' && !record.cancelledAt && <details><summary>Correct this record</summary><p className="soft">This version stays visible. The corrected version must be signed again.</p><ActionForm action={correctRecord} submit="Start a correction" quiet hidden={{ recordId: id }}><Reason id="correction-reason" /></ActionForm></details>}
          {open && versions.length === 1 && <details><summary>Cancel this record</summary><p className="soft">It stays visible as cancelled.</p><ActionForm action={cancelRecord} submit="Cancel record" danger hidden={{ recordId: id }}><Reason id="cancel-reason" /></ActionForm></details>}
        </section>
      )}
    </>
  );
}
