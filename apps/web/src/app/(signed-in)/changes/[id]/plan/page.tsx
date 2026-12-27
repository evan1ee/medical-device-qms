import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ActionForm } from '../../../../../components/action-form.tsx';
import { AgentsOff, AiHelp, TaskBadge } from '../../../../../components/ai-work.tsx';
import { firstViewNames, marketTitle, personText, PlanContent, planTexts } from '../../../../../components/change-plan.tsx';
import { OwnerChoice, pathNames } from '../../../../../components/change-request.tsx';
import { Badge, Reason } from '../../../../../components/content.tsx';
import { get } from '../../../../../lib/api.ts';
import { kindByType, kinds, settings, titleOf } from '../../../../../lib/kinds.ts';
import { viewsOf, type AgentTaskSummary, type Listed, type Me, type Person, type PlanRow, type PlanView, type RequestView } from '../../../../../lib/types.ts';
import { discard, giveFirstView, openGate1, savePlan, startPlan } from '../../../../actions.ts';
import { Crumbs } from '../../../../../components/page.tsx';
import { AiNote } from '../../../../../components/status.tsx';

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [r, { plan: p }, me, people, tasks] = await Promise.all([get<RequestView>(`change-requests/${id}`), get<{ plan: PlanView | null }>(`change-requests/${id}/plan`), get<Me>('me'), get<Person[]>('users'), get<AgentTaskSummary[]>('agent-tasks')]), aiTasks = tasks.filter((t) => t.changeRequestId === id);
  if (!p) redirect(`/changes/${id}`); // Its draft was discarded.
  const draft = p.revision.status === 'draft', held = p.item.heldByPackageId;
  const records = draft ? (await Promise.all(kinds.filter((k) => !settings.includes(k.slug)).map((k) => get<Listed[]>(k.slug)))).flat() : [];
  const titles = new Map(records.map((x) => [x.item.id, titleOf(kindByType(x.item.type), (x.released ?? x.open)!.content).slice(0, 80)])), listed = new Set(p.rows.map((x) => x.itemId));
  const undecided = p.rows.filter((x) => !x.decided).length;
  const row = ({ itemId, key, decided, current, because }: PlanRow) => {
    const stale = decided && current && decided.revisionId !== current.revisionId;
    return (
      <tr key={itemId} className={decided && !stale ? '' : 'undecided'}>
        <td><input type="hidden" name="itemId" value={itemId} /><input type="hidden" name={`revision-${itemId}`} value={decided?.revisionId ?? current?.revisionId ?? ''} />
          <Link href={`/items/${itemId}`} target="_blank">{key}</Link>{current ? `, revision ${current.label}` : ', withdrawn'}<br />{titles.get(itemId)}{because.length > 0 && <><br /><small>{because.map((b) => b[0]!.toUpperCase() + b.slice(1)).join('; ')}</small></>}
          {stale && <><br /><label className="check"><input type="checkbox" name={`checked-${itemId}`} value={current.revisionId} /> I read revision {current.label}; this still holds</label></>}</td>
        <td><select name={`decision-${itemId}`} aria-label={`Decision for ${key}`} defaultValue={decided ? (decided.changes ? 'changes' : 'stays') : ''}><option value="">{decided ? 'Remove from the plan' : 'Not decided'}</option><option value="changes">Will change</option><option value="stays">Not affected</option></select></td>
        <td><textarea name={`note-${itemId}`} aria-label={`Explanation for ${key}`} rows={2} defaultValue={decided?.note} /></td>
      </tr>
    );
  };
  return (
    <>
      <Crumbs trail={[['/changes', 'Change Requests'], [`/changes/${r.id}`, r.key]]} />
      <h1>Change Plan {p.item.key}, revision {p.revision.label} <Badge code={p.revision.status} /></h1>
      <section>
        <dl>
          <div><dt>Change Request</dt><dd><Link href={`/changes/${r.id}`}>{r.key} {r.title}</Link></dd></div>
          <div><dt>What should change</dt><dd>{r.description}</dd></div>
          {r.merged.length > 0 && <div><dt>Includes</dt><dd>{r.merged.map((m) => <div key={m.id}><Link href={`/changes/${m.id}`}>{m.key} {m.title}</Link></div>)}</dd></div>}
          <div><dt>Path</dt><dd>{r.path ? pathNames[r.path] : 'Waiting for triage'}</dd></div>
          <div><dt>Gate 1</dt><dd>{p.approved ? 'Approved' : 'Not approved yet'}{held && <>. <Link href={`/packages/${held}`}>Open its package</Link></>}</dd></div>
        </dl>
      </section>
      {p.problems.length > 0 && <section className="problems"><h2>Before Gate 1</h2><ul>{p.problems.map((x) => <li key={x}>{x[0]!.toUpperCase() + x.slice(1)}</li>)}</ul></section>}

      {draft ? (
        <section>
          <h2>Plan</h2>
          <ActionForm key={p.revision.contentHash} action={savePlan} submit="Save plan" keep hidden={{ revisionId: p.revision.id, basedOn: p.revision.contentHash }}>
            {planTexts.map(([name, title]) => <div key={name} className="field"><label htmlFor={name}>{title}</label><textarea id={name} name={name} rows={3} defaultValue={p.content[name]} /></div>)}
            <h3>Affected records{undecided > 0 && `, ${undecided} not decided`}</h3>
            <p className="soft">Say what will change. After each save, the records next to it appear here, and each needs a decision. Records without a link are not found, so add them yourself.</p>
            {p.rows.length > 0 && <div className="scroll"><table className="plan"><thead><tr><th>Record</th><th>Decision</th><th>What will change, or why it is not affected</th></tr></thead><tbody>{p.rows.map(row)}</tbody></table></div>}
            <fieldset className="after"><legend>Add a record</legend>
              <div className="field"><label htmlFor="add">Record</label><select id="add" name="add"><option value="">None</option>{kinds.map((k) => { const of = records.filter((x) => x.item.type === k.type && !listed.has(x.item.id)); return of.length > 0 && <optgroup key={k.slug} label={k.many}>{of.map((x) => <option key={x.item.id} value={`${x.item.id}|${(x.released ?? x.open)!.id}`}>{x.item.key} {titles.get(x.item.id)}</option>)}</optgroup>; })}</select></div>
              <div className="field"><label htmlFor="addDecision">Decision</label><select id="addDecision" name="addDecision"><option value="changes">Will change</option><option value="stays">Not affected</option></select></div>
              <div className="field"><label htmlFor="addNote">What will change, or why it is not affected</label><input id="addNote" name="addNote" /></div>
            </fieldset>
            <fieldset className="rows"><legend>Follow-up actions</legend><div className="scroll"><table><thead><tr><th>Action</th><th>Owner</th><th>Due</th></tr></thead><tbody>
              {[...p.content.actions, ...Array.from({ length: 2 }, () => ({ id: '', text: '', ownerId: '', dueOn: '' }))].map((a, i) => (
                <tr key={i}><td><input type="hidden" name="actionId" value={a.id} /><input name="action" aria-label={`Action ${i + 1}`} defaultValue={a.text} /></td><td><OwnerChoice people={people} value={a.ownerId} aria-label={`Owner of action ${i + 1}`} /></td><td><input name="dueOn" type="date" aria-label={`Due date of action ${i + 1}`} defaultValue={a.dueOn} /></td></tr>))}
            </tbody></table></div><small>Such as training, telling a supplier or using up stock. The change is closed only when all are done. Clear the text to remove one; save to get more rows.</small></fieldset>
          </ActionForm>
        </section>
      ) : <section><h2>Plan</h2><PlanContent plan={p.content} />{p.revision.status === 'released' && r.status === 'accepted' && !r.released && <div className="after"><p className="soft">If another record must change too, revise the plan. It goes through Gate 1 again.</p><ActionForm action={startPlan} submit="Start a new revision" quiet hidden={{ requestId: r.id }} /></div>}</section>}

      {(draft || aiTasks.length > 0) && (
        <section className="from-ai">
          <h2>Further impacts found by an AI assistant</h2>
          <AiNote />
          {aiTasks.length > 0 && <ul>{aiTasks.map((t) => <li key={t.id}><Link href={`/ai-tasks/${t.id}`}>{t.key}</Link> <TaskBadge code={t.status} />{t.suggestions > 0 && ` ${t.decided} of ${t.suggestions} decided`}</li>)}</ul>}
          {draft && !me.testInstallation && <AgentsOff />}
          {draft && me.testInstallation && <><p className="soft">First save your own assessment: what will change, the effect on risk, and your decision about at least one record. The assistant then looks for what is missing. You decide on each suggestion.</p><Link className="button quiet" href={`/ai-tasks/new?change=${r.id}`}>Ask an AI assistant</Link></>}
        </section>
      )}

      <AiHelp itemId={p.item.id} revision={p.revision} />

      {draft && (
        <section>
          <h2>First view on the authorities</h2>
          <p className="soft">This change concerns {p.markets.map((m) => m.name).join(', ')}, because of the products it changes.</p>
          {p.content.firstView ? viewsOf(p.content.firstView).map((v) => <p key={v.market}><strong>{marketTitle(p.markets, v.market)}:</strong> {firstViewNames[v.view]}. {v.reason} <span className="soft">({personText(p.content.firstView!)})</span></p>) : <p className="soft">None yet.</p>}
          {p.content.firstView && !p.firstViewCurrent && <p className="error">The plan changed after this view was given.</p>}
          {me.regulatoryLead ? (
            <ActionForm key={p.revision.contentHash} action={giveFirstView} submit="Record first view" hidden={{ revisionId: p.revision.id, basedOn: p.revision.contentHash }}>
              {p.markets.map((m) => { const v = p.content.firstView && viewsOf(p.content.firstView).find((x) => x.market === m.code); return (
                <fieldset key={m.code}><legend>{m.name}</legend><input type="hidden" name="market" value={m.code} />
                  <div className="field"><label htmlFor={`view-${m.code}`}>Must {m.authority} be told?</label><select id={`view-${m.code}`} name={`view-${m.code}`} defaultValue={v?.view ?? ''} required><option value="">Choose…</option>{Object.entries(firstViewNames).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
                  <div className="field"><label htmlFor={`reason-${m.code}`}>Why *</label><input id={`reason-${m.code}`} name={`reason-${m.code}`} defaultValue={v?.reason} required /></div>
                </fieldset>); })}
            </ActionForm>
          ) : <p>The Regulatory Lead records it once the plan is complete. The final decision follows before release.</p>}
        </section>
      )}
      {draft && (
        <section>
          <h2>Next step</h2>
          {held ? <p>The plan is in <Link href={`/packages/${held}`}>its Gate 1 package</Link>.</p> : p.problems.length > 0 ? <p>Resolve the points above. Then the plan can go to Gate 1.</p> : <ActionForm action={openGate1} submit="Prepare Gate 1" hidden={{ requestId: r.id }} />}
          {!held && <details><summary>Discard this draft</summary><ActionForm action={discard} submit="Discard draft" danger hidden={{ revisionId: p.revision.id }}><Reason id="discard-reason" /></ActionForm></details>}
        </section>
      )}
    </>
  );
}
