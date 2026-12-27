import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ActionForm } from '../../../../components/action-form.tsx';
import { AiHelp, PersonalData } from '../../../../components/ai-work.tsx';
import { EffectivityRows } from '../../../../components/change-release.tsx';
import { Badge, ContentView, Fields, Reason, type MappingChoices } from '../../../../components/content.tsx';
import { approvedTests, EvidenceLinks } from '../../../../components/evidence-links.tsx';
import { DocumentView } from '../../../../components/text.tsx';
import { DocumentUpdates } from '../../../../components/updates.tsx';
import { SourceView } from '../../../../components/source.tsx';
import { get } from '../../../../lib/api.ts';
import { kindBySlug, kindByType, label, startedElsewhere, time, titleOf } from '../../../../lib/kinds.ts';
import { lookups } from '../../../../lib/lookup.ts';
import type { AuditEntry, Content, EvidenceLink, History, ItemChange, Link as TraceLink, Listed, OldRating, Outline, Person, RequestSummary, Updates } from '../../../../lib/types.ts';
import { addLink, assessLink, considerRisks, discard, removeLink, revise, saveDraft } from '../../../actions.ts';
import { FileLink } from '../../../../components/markets.tsx';
import { TraceChain } from '../../../../components/chain.tsx';
import { AuditTrail, Crumbs, Split } from '../../../../components/page.tsx';
import { RiskBadge, StatusBadge, factRows } from '../../../../components/status.tsx';

/** The two belong together: the PDF cannot contain signatures that were given after it was made. */
const ReleasedPdf = ({ revisionId }: { revisionId: string }) => <p><a href={`/pdfs/documents/${revisionId}`} target="_blank">Open the released PDF</a> · <a href={`/pdfs/documents/${revisionId}/signatures`} target="_blank">Open its signature page</a></p>;

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ item, revisions }, links, audit, names, change, requests] = await Promise.all([get<History>(`items/${id}`), get<{ upstream: TraceLink[]; downstream: TraceLink[] }>(`items/${id}/links`), get<AuditEntry[]>(`audit/item/${id}`), lookups(), get<ItemChange>(`items/${id}/change`), get<RequestSummary[]>('change-requests')]);
  if (item.type === 'change.plan') redirect(`/changes/${revisions[0]!.content.changeRequestId}/plan`);
  if (['change.review', 'change.release_decision'].includes(item.type)) redirect(`/changes/${revisions[0]!.content.changeRequestId}/release`);
  const kind = kindByType(item.type);
  const open = revisions.find((r) => ['draft', 'in_review'].includes(r.status)), released = revisions.find((r) => r.status === 'released');
  const current = open ?? released ?? revisions[0]!, draft = open?.status === 'draft' ? open : undefined;
  const targets = kind?.links ?? [];
  // Whether a file has expired is the API's answer, not the screen's.
  const expired = released?.facts.find((f) => f.label === 'Expired');
  const candidates = draft ? await Promise.all(targets.map((t) => get<Listed[]>(t.to))) : [];
  const [evidence, tests] = kind?.evidence ? await Promise.all([get<EvidenceLink[]>(`items/${id}/evidence`), draft ? approvedTests() : []]) : [[], []];
  const lines = item.type === 'risk.fmea' ? (await get<Listed[]>('fmea-lines')).filter((l) => (l.open ?? l.released)!.content.fmeaItemId === item.id) : [];
  // Ratings are chosen from the Risk Plan revision this line is judged under, or else from the product's plan.
  let scales: Content | undefined;
  if (draft && item.type === 'risk.fmea_line') {
    const [plans, fmeas] = await Promise.all([get<Listed[]>('risk-plans'), get<Listed[]>('fmeas')]);
    const fmea = fmeas.find((x) => x.item.id === draft.content.fmeaItemId), link = links.upstream.find((l) => l.dependentRevisionId === draft.id && l.type === 'evaluated_under');
    const plan = plans.find((x) => (link ? x.item.id === link.upstreamItemId : (x.released ?? x.open)!.content.productItemId === (fmea?.open ?? fmea?.released)?.content.productItemId));
    scales = ([plan?.released, plan?.open].find((r) => r && r.id === link?.lastAssessment?.revisionId) ?? plan?.released ?? plan?.open)?.content;
  }
  let mapping: MappingChoices | undefined;
  if (draft && item.type === 'risk.rating_mapping') {
    const [plans, fmeas, ratings] = await Promise.all([get<Listed[]>('risk-plans'), get<Listed[]>('fmeas'), get<OldRating[]>(`fmeas/${draft.content.fmeaItemId}/old-ratings`)]);
    const fmea = fmeas.find((x) => x.item.id === draft.content.fmeaItemId), plan = plans.find((x) => x.released && x.released.content.productItemId === (fmea?.open ?? fmea?.released)?.content.productItemId);
    mapping = { ratings, plan: plan?.released ? { id: plan.released.id, name: `${plan.item.key}, revision ${plan.released.label}`, content: plan.released.content } : undefined };
  }
  const outlines = new Map(item.type === 'documents.document' ? await Promise.all([open, released].filter((r) => r !== undefined).map(async (r) => [r.id, await get<Outline>(`documents/revisions/${r.id}/outline`)] as const)) : []);
  const [updates, people] = item.type === 'documents.document' && released ? await Promise.all([get<Updates>(`documents/revisions/${released.id}/updates`), get<Person[]>('users')]) : [];
  const saved = audit.findLast((a) => ['item created', 'draft opened', 'draft edited'].includes(a.action));
  const setting = ['change.questions', 'documents.template', 'access.approver_roster', 'ai_work.instructions', 'regulatory.requirements', 'regulatory.company'].includes(item.type), usable = requests.filter((r) => r.status === 'accepted' && !r.released && (r.path === 'settings') === setting);
  /** A draft of something released always belongs to one change. */
  const forChange = (submit: string) => (usable.length === 0 ? <p className="soft">A change of this record starts with an accepted <Link href="/changes">Change Request</Link>.</p> : (
    <ActionForm action={revise} submit={submit} quiet hidden={{ itemId: item.id }}><div className="field"><label htmlFor="changeRequestId">For which change</label><select id="changeRequestId" name="changeRequestId" required defaultValue={usable.length === 1 ? usable[0]!.id : ''}><option value="">Choose…</option>{usable.map((r) => <option key={r.id} value={r.id}>{r.key} {r.title}</option>)}</select></div></ActionForm>
  ));
  const linksOf = (revisionId?: string) => links.upstream.filter((l) => l.dependentRevisionId === revisionId);

  const verdict = (facts: { label: string; value: string }[], name: string) => { const f = facts.find((x) => x.label === name); return f ? <RiskBadge verdict={f.value.split('\n')[0]!} /> : '–'; };

  return (
    <>
      <Crumbs trail={kind ? [[startedElsewhere[kind.slug] ?? `/records/${kind.slug}`, kind.many]] : []} />
      <div className="top">
        <h1>{item.key} {titleOf(kind, current.content)}</h1>
        {item.heldByPackageId && <Link href={`/packages/${item.heldByPackageId}`}>In a package</Link>}
      </div>
      <p className="jump"><a href="#history">History and audit trail</a></p>

      <Split side={<>
          {[open, released].filter((r) => r !== undefined).filter((r) => targets.length > 0 || linksOf(r.id).length > 0).map((r) => (
            <section key={r.id}>
              <h2>Links of revision {r.label}</h2>
              {linksOf(r.id).length === 0 && <p className="soft">None linked.</p>}
              {linksOf(r.id).map((l) => (
                <div key={l.id} className="field">
                  <span>{label(l.type)} <Link href={`/items/${l.upstreamItemId}`}>{l.upstreamKey}</Link> <Badge code={l.state} /> {l.rationale}</span>
                  {r.status !== 'in_review' && (
                    <details open={l.state === 'suspect'}>
                      <summary>Check this link</summary>
                      <p className="soft">Read {l.upstreamKey} first. Then record why {item.key} is right for it, or change {item.key}.</p>
                      <ActionForm action={assessLink} submit="Confirm link" quiet hidden={{ linkId: l.id }}>
                        <div className="field"><label htmlFor={`upstream-${l.id}`}>Checked against</label><select id={`upstream-${l.id}`} name="upstream">
                          {l.upstreamOpen && <option value={`${l.upstreamOpen.revisionId}|${l.upstreamOpen.hash}`}>The open draft</option>}
                          {l.upstreamReleased && <option value={`${l.upstreamReleased.revisionId}|${l.upstreamReleased.hash}`}>The released revision</option>}
                        </select></div>
                        <Reason id={`rationale-${l.id}`} name="rationale" text="Why it is right" />
                      </ActionForm>
                    </details>
                  )}
                  {r.status === 'draft' && <details><summary>Remove this link</summary><ActionForm action={removeLink} submit="Remove link" danger hidden={{ linkId: l.id }}><Reason id={`remove-${l.id}`} /></ActionForm></details>}
                </div>
              ))}
              {r === draft && targets.length > 0 && (
                <details open={linksOf(r.id).length === 0}>
                  <summary>Add a link</summary>
                  <ActionForm action={addLink} submit="Add link" hidden={{ revisionId: r.id }}>
                    <div className="field"><label htmlFor="upstream">Link to</label><select id="upstream" name="upstream" required>
                      <option value="">Choose…</option>
                      {targets.map((t, i) => <optgroup key={t.to} label={t.label}>{candidates[i]!.flatMap((c) => [c.released, c.open].flatMap((u) => (u ? [<option key={u.id} value={`${t.type}|${u.id}|${u.contentHash}`}>{c.item.key} {u.label} ({label(u.status).toLowerCase()}): {titleOf(kindBySlug(t.to), u.content).slice(0, 80)}</option>] : [])))}</optgroup>)}
                    </select></div>
                    <Reason id="link-rationale" name="rationale" text="Why it is right" />
                  </ActionForm>
                </details>
              )}
            </section>
          ))}
          {links.downstream.length > 0 && <section><h2>Used by</h2><ul>{links.downstream.map((l) => <li key={l.id}><Link href={`/items/${l.dependentItemId}`}>{l.dependentKey}</Link> <Badge code={l.state} /></li>)}</ul></section>}
      </>}>
        {open && (
          <section>
            <h2>Revision {open.label} <Badge code={open.status} /></h2>
            {change.holder && <p>For <Link href={`/changes/${change.holder.id}`}>{change.holder.key} {change.holder.title}</Link></p>}
            {draft && released && !change.holder && !item.heldByPackageId && <div className="error"><p>No change holds this draft any more. Discard it, or take it over with its content.</p>{forChange('Take over this draft')}</div>}
            <SourceView source={open.source} />
            {draft && saved && <p className="soft" role="status">Last saved by {saved.actorName}, {time(saved.at)}</p>}
            {draft && item.type === 'regulatory.market_file' ? <FileLink itemId={item.id} /> : null}
            {draft && kind && item.type !== 'regulatory.market_file' ? (
              // The key reloads the form when the stored draft changes, so an old form never overwrites a colleague's edit.
              <ActionForm key={draft.contentHash} action={saveDraft} submit="Save draft" keep hidden={{ recordKind: kind.slug, revisionId: draft.id, basedOn: draft.contentHash }}><Fields kind={kind} content={draft.content} names={names} scales={scales} mapping={mapping} outline={outlines.get(draft.id)} /></ActionForm>
            ) : <ContentView type={item.type} content={open.content} facts={open.facts} previous={released?.content} names={names} />}
            {draft && draft.facts.length > 0 && <dl className="after">{factRows(draft.facts)}</dl>}
            {draft && !item.heldByPackageId && <details><summary>Discard this draft</summary><ActionForm action={discard} submit="Discard draft" danger hidden={{ revisionId: draft.id }}><Reason id="discard-reason" /></ActionForm></details>}
          </section>
        )}
        {released && (
          <section>
            <h2>Revision {released.label} <Badge code="released" />{expired && <> <StatusBadge code="expired">Expired</StatusBadge></>}{updates?.outdated && <> <Badge code="outdated" /></>}</h2>
            <SourceView source={released.source} />
            <ContentView type={item.type} content={released.content} facts={released.facts} names={names} />
            {change.effectivity && <><h3 className="after">From when it applies, set by <Link href={`/changes/${change.effectivity.changeRequestId}/release`}>{change.effectivity.changeRequestRef}</Link></h3><dl><EffectivityRows of={change.effectivity} /></dl></>}
            {!open && !item.heldByPackageId && <div className="after">{forChange('Start a new revision')}</div>}
          </section>
        )}
        {[open, released].filter((r) => r !== undefined).map((r) => <AiHelp key={r.id} itemId={item.id} revision={r} />)}
        {released && updates && <DocumentUpdates revisionId={released.id} label={released.label} updates={updates} people={people!} draft={open?.label} />}
        {[open, released].filter((r) => r !== undefined && outlines.has(r.id)).map((r) => <section key={r!.id}><h2>How revision {r!.label} reads</h2>
          {r!.status === 'draft' ? <p><a href={`/pdfs/drafts/${r!.id}`} target="_blank">Open as PDF, marked as draft</a></p> : r!.status === 'in_review' ? <p>Its PDF waits for signatures. Open it from <Link href={`/packages/${outlines.get(r!.id)!.frozen!.packageId}`}>its package</Link>.</p> : <ReleasedPdf revisionId={r!.id} />}
          <DocumentView outline={outlines.get(r!.id)!} title={String(r!.content.title)} /></section>)}
        {lines.length > 0 && (
          <section className="scroll">
            <h2>Lines</h2>
            <table><thead><tr><th>Number</th><th>Function or step</th><th>Hazardous situation</th><th>Harm</th><th>Initial risk</th><th>Residual risk</th></tr></thead>
              <tbody>{lines.map((l) => { const r = (l.open ?? l.released)!, quality = r.content.classification === 'quality_only'; return <tr key={l.item.id}><td><Link href={`/items/${l.item.id}`}>{l.item.key}</Link></td><td>{String(r.content.functionOrStep)}</td><td>{String(r.content.hazardousSituation)}</td><td>{String(r.content.harm)}</td><td>{quality ? '–' : verdict(r.facts, 'Initial risk')}</td><td>{quality ? 'Quality only' : verdict(r.facts, 'Residual risk')}</td></tr>; })}</tbody></table>
          </section>
        )}
        {draft && item.type === 'risk.evaluation' && (
          <section>
            <h2>Consider all risks</h2>
            <p>Read every hazard, safety line and conclusion first. This records that you considered them as they are now. If one changes later, this evaluation needs a check.</p>
            <ActionForm action={considerRisks} submit="I have considered all current risks" quiet hidden={{ revisionId: draft.id }}><Reason id="consideration" name="rationale" text="How you considered them" /></ActionForm>
          </section>
        )}
        {kind?.evidence && [open, released].filter((r) => r !== undefined).map((r) => <EvidenceLinks key={r.id} revision={r} links={evidence.filter((l) => l.dependentRevisionId === r.id)} tests={tests} />)}
        <TraceChain of={`items/${item.id}`} />
        <PersonalData itemId={item.id} />
        <section id="history">
          <h2>History</h2>
          {revisions.filter((r) => r !== open && r !== released).map((r) => <details key={r.id}><summary>Revision {r.label}: {label(r.status).toLowerCase()}</summary><SourceView source={r.source} />{item.type === 'documents.document' && r.releasedAt && <ReleasedPdf revisionId={r.id} />}<ContentView type={item.type} content={r.content} facts={r.facts} names={names} /></details>)}
          <AuditTrail entries={audit} />
        </section>
      </Split>
    </>
  );
}
