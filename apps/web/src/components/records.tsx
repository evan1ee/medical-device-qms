import Link from 'next/link';
import type { ReactNode } from 'react';
import { kinds, label, time, titleOf } from '../lib/kinds.ts';
import type { Lookups } from '../lib/lookup.ts';
import type { Deviation, Listed, Person, Review, Signature, Test, Version } from '../lib/types.ts';
import { Badge, FileChoice, Files } from './content.tsx';

const dispositions: [string, string][] = [['', 'Not decided yet'], ['results_valid', 'The results stay valid'], ['retest', 'Repeat the test'], ['design_change', 'Change the design']];
const results: [string, string][] = [['', 'Not entered'], ['pass', 'Pass'], ['fail', 'Fail'], ['not_tested', 'Not tested']];
const limits = (c: Test['checks'][number]) => [c.lower && `at least ${c.lower}`, c.upper && `at most ${c.upper}`].filter(Boolean).join(', ') + (c.lower || c.upper ? ` ${c.unit}` : '');
const Row = ({ name, children }: { name: string; children: ReactNode }) => <div><dt>{name}</dt><dd>{children || <em>empty</em>}</dd></div>;
const personOf = (people: Person[], id: string) => people.find((p) => p.id === id)?.name ?? 'Unknown';
type Shared = { names: Lookups; people: Person[] };

/** One version of a test, deviation or design review, exactly as stored. */
export function VersionView({ type, version, names, people }: Shared & { type: string; version: Version }) {
  return (
    <>
      <dl>
        {version.correctionReason && <Row name="Correction, because">{version.correctionReason}</Row>}
        {type === 'verification.test' && <TestView t={version.content as Test} names={names} people={people} />}
        {type === 'verification.deviation' && <DeviationView d={version.content as Deviation} names={names} />}
        {type === 'design.review' && <ReviewView r={version.content as Review} names={names} people={people} />}
        {version.facts.map((f) => <div key={f.label} className="fact"><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
      </dl>
      {type === 'verification.test' && <Results t={version.content as Test} />}
      <Signatures all={version.signatures} />
    </>
  );
}
export function Signatures({ all }: { all: Signature[] }) {
  return all.length === 0 ? null : <ul className="after">{all.map((s) => <li key={s.id}>{label(s.meaning)}{s.approvalFunction && `, ${s.approvalFunction}`}: {s.signerName}{s.actingForName && ` for ${s.actingForName}`}, {time(s.signedAt)}{!s.counts && ' (no longer counts, the content changed)'}</li>)}</ul>;
}

function TestView({ t, names, people }: Shared & { t: Test }) {
  return (
    <>
      <Row name="Protocol"><Link href={`/items/${t.protocolItemId}`}>{t.protocolLabel}</Link></Row>
      <Row name="Tested item"><Link href={`/items/${t.outputItemId}`}>{t.outputLabel}</Link></Row>
      <Row name="Tester">{personOf(people, t.testerId)}</Row><Row name="Date">{t.testedOn}</Row><Row name="Samples">{t.samples}</Row>
      <Row name="Equipment">{t.equipment.map((e) => `${e.name}, ${e.calibrationDue ? `calibration due ${e.calibrationDue}` : 'no calibration date'}${e.note && `, ${e.note}`}`).join('\n')}</Row>
      <Row name="Notes">{t.notes}</Row><Row name="Evidence files"><Files ids={t.fileIds} names={names} /></Row>
      {t.changedFailures.length > 0 && <div className="changed"><dt>Failures changed before signing</dt><dd>{t.changedFailures.join('\n')}</dd></div>}
    </>
  );
}
const Checks = ({ t }: { t: Test }) => <tr><th>Sample</th>{t.checks.map((c) => <th key={c.itemId} scope="col"><Link href={`/items/${c.itemId}`}>{c.key}</Link> {c.criterion || c.statement}<br />{limits(c)}</th>)}</tr>;
function Results({ t }: { t: Test }) {
  return (
    <div className="scroll after"><table className="grid"><thead><Checks t={t} /></thead>
      <tbody>{t.results.map((s, i) => <tr key={i}><th scope="row">{s.sample}</th>{s.entries.map((e, c) => <td key={c}>{e.value !== null && `${e.value} ${t.checks[c]!.unit} `}{e.result ? <Badge code={e.result} /> : <em>not entered</em>}{e.observation && <><br />{e.observation}</>}</td>)}</tr>)}</tbody></table></div>
  );
}
export function TestFields({ t, names }: { t: Test; names: Lookups }) {
  const failed = t.results.some((s) => s.entries.some((e) => e.result === 'fail'));
  return (
    <>
      <div className="field"><label htmlFor="testedOn">Date of the test</label><input id="testedOn" name="testedOn" type="date" defaultValue={t.testedOn ?? ''} /></div>
      <div className="field"><label htmlFor="samples">Samples</label><textarea id="samples" name="samples" rows={2} defaultValue={t.samples} aria-describedby="samples-help" /><small id="samples-help">Lot or serial numbers, and how they were made.</small></div>
      <fieldset className="rows">
        <legend>Equipment</legend>
        <div className="scroll"><table><thead><tr><th>Name and number</th><th>Calibration due</th><th>Note</th></tr></thead><tbody>
          {[...t.equipment, ...Array.from({ length: 2 }, () => ({ name: '', calibrationDue: null, note: '' }))].map((e, i) => <tr key={i}><td><input name="equipment" aria-label={`Equipment ${i + 1}`} defaultValue={e.name} /></td><td><input name="calibrationDue" type="date" aria-label={`Calibration due ${i + 1}`} defaultValue={e.calibrationDue ?? ''} /></td><td><input name="equipmentNote" aria-label={`Equipment note ${i + 1}`} defaultValue={e.note} /></td></tr>)}
        </tbody></table></div>
        <small>If equipment needs no calibration, leave the date empty and say why in the note. Save to get more rows.</small>
      </fieldset>
      <fieldset className="rows">
        <legend>Results</legend>
        <div className="scroll"><table className="grid"><thead><Checks t={t} /></thead><tbody>{t.results.map((s, i) => (
          <tr key={i}><td><input name="sample" aria-label={`Name of sample ${i + 1}`} defaultValue={s.sample} /></td>
            {s.entries.map((e, c) => { const at = `${t.checks[c]!.key}, sample ${i + 1}`; return (
              <td key={c}><input name="value" inputMode="decimal" placeholder="Value" aria-label={`Value of ${at}`} defaultValue={e.value ?? ''} />
                <select name="result" aria-label={`Result of ${at}`} defaultValue={e.result}>{results.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
                <input name="observation" placeholder="Observation" aria-label={`Observation of ${at}`} defaultValue={e.observation} /></td>); })}</tr>))}</tbody></table></div>
      </fieldset>
      <div className="field"><label htmlFor="notes">Notes</label><textarea id="notes" name="notes" rows={2} defaultValue={t.notes} /></div>
      <FileChoice ids={t.fileIds} names={names} />
      {failed && <div className="field"><label htmlFor="reason">Reason, if you change a recorded failure</label><input id="reason" name="reason" /></div>}
    </>
  );
}

function DeviationView({ d, names }: { d: Deviation; names: Lookups }) {
  return <><Row name="What happened">{d.description}</Row><Row name="Cause and effect">{d.assessment}</Row><Row name="Decision">{dispositions.find(([v]) => v === d.disposition)?.[1]}</Row><Row name="Evidence files"><Files ids={d.fileIds} names={names} /></Row></>;
}
export function DeviationFields({ d, names }: { d?: Deviation; names: Lookups }) {
  return (
    <>
      <div className="field"><label htmlFor="description">What happened *</label><textarea id="description" name="description" rows={3} required defaultValue={d?.description} /></div>
      <div className="field"><label htmlFor="assessment">Cause and effect on the results</label><textarea id="assessment" name="assessment" rows={3} defaultValue={d?.assessment} /></div>
      <div className="field"><label htmlFor="disposition">Decision</label><select id="disposition" name="disposition" defaultValue={d?.disposition ?? ''}>{dispositions.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
      <FileChoice ids={d?.fileIds ?? []} names={names} />
    </>
  );
}

function ReviewView({ r, names, people }: Shared & { r: Review }) {
  return (
    <>
      <Row name="Product">{names.products.find((p) => p.value === r.productItemId)?.text}</Row><Row name="Title">{r.title}</Row><Row name="Date">{r.heldOn}</Row><Row name="Scope">{r.scope}</Row>
      <Row name="Reviewed records">{r.reviewed.map((x) => <div key={x.revisionId}><Link href={`/items/${x.itemId}`}>{x.key}</Link> revision {x.label}</div>)}</Row>
      <Row name="Participants">{r.participants.map((p) => `${personOf(people, p.userId)}${p.role && `, ${p.role}`}`).join('\n')}</Row><Row name="Guests">{r.guests}</Row><Row name="Decisions">{r.decisions}</Row>
      <Row name="Actions">{r.actions.map((a) => `${a.text} (${personOf(people, a.ownerId)}${a.dueOn ? `, due ${a.dueOn}` : ''}${a.blocking ? ', blocks release' : ''})`).join('\n') || 'None'}</Row>
      <Row name="Evidence files"><Files ids={r.fileIds} names={names} /></Row>
    </>
  );
}
/** `items` holds the current records of every kind, in the order of `kinds`. */
export function ReviewFields({ r, names, people, items }: Shared & { r?: Review; items: Listed[][] }) {
  const chosen = new Set(r?.reviewed.map((x) => x.revisionId)), listed = new Set<string>(), active = people.filter((p) => p.active || r?.participants.some((x) => x.userId === p.id) || r?.actions.some((a) => a.ownerId === p.id));
  const options = kinds.flatMap((k, i) => items[i]!.flatMap((c) => [c.open, c.released].flatMap((v) => (v ? [(listed.add(v.id), { id: v.id, text: `${c.item.key} ${v.label} (${label(v.status).toLowerCase()}): ${titleOf(k, v.content).slice(0, 80)}` })] : []))));
  const older = r?.reviewed.filter((x) => !listed.has(x.revisionId)).map((x) => ({ id: x.revisionId, text: `${x.key} ${x.label} (no longer current)` })) ?? [];
  const Who = ({ name, value, title }: { name: string; value: string; title: string }) => <select name={name} aria-label={title} defaultValue={value}><option value="">Choose…</option>{active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>;
  return (
    <>
      <div className="field"><label htmlFor="productItemId">Product *</label><select id="productItemId" name="productItemId" required defaultValue={r?.productItemId ?? ''}><option value="">Choose…</option>{names.products.map((p) => <option key={p.value} value={p.value}>{p.text}</option>)}</select></div>
      <div className="field"><label htmlFor="title">Title *</label><input id="title" name="title" required defaultValue={r?.title} /></div>
      <div className="field"><label htmlFor="heldOn">Date</label><input id="heldOn" name="heldOn" type="date" defaultValue={r?.heldOn ?? ''} /></div>
      <div className="field"><label htmlFor="scope">Scope</label><textarea id="scope" name="scope" rows={2} defaultValue={r?.scope} /></div>
      <fieldset><legend>Reviewed records</legend><div className="choices">{[...older, ...options].map((o) => <label key={o.id}><input type="checkbox" name="reviewedRevisionIds" value={o.id} defaultChecked={chosen.has(o.id)} /> {o.text}</label>)}</div></fieldset>
      <fieldset className="rows"><legend>Participants</legend><table><tbody>
        {[...(r?.participants ?? []), ...Array.from({ length: 3 }, () => ({ userId: '', role: '' }))].map((p, i) => <tr key={i}><td><Who name="participant" value={p.userId} title={`Participant ${i + 1}`} /></td><td><input name="role" placeholder="Role in this review" aria-label={`Role ${i + 1}`} defaultValue={p.role} /></td></tr>)}
      </tbody></table><small>Every participant signs. At least one must not have written any of the reviewed records. Save to get more rows.</small></fieldset>
      <div className="field"><label htmlFor="guests">Guests without an account</label><input id="guests" name="guests" defaultValue={r?.guests} /></div>
      <div className="field"><label htmlFor="decisions">Decisions</label><textarea id="decisions" name="decisions" rows={3} defaultValue={r?.decisions} /></div>
      <fieldset className="rows"><legend>Actions</legend><div className="scroll"><table><thead><tr><th>Action</th><th>Owner</th><th>Due</th><th>Blocks release</th></tr></thead><tbody>
        {[...(r?.actions ?? []), ...Array.from({ length: 2 }, () => ({ id: '', text: '', ownerId: '', dueOn: null, blocking: false }))].map((a, i) => (
          <tr key={i}><td><input type="hidden" name="actionId" value={a.id} /><input name="action" aria-label={`Action ${i + 1}`} defaultValue={a.text} /></td><td><Who name="owner" value={a.ownerId} title={`Owner of action ${i + 1}`} /></td><td><input name="dueOn" type="date" aria-label={`Due date of action ${i + 1}`} defaultValue={a.dueOn ?? ''} /></td>
            <td><select name="blocking" aria-label={`Action ${i + 1} blocks release`} defaultValue={a.blocking ? 'yes' : 'no'}><option value="no">No</option><option value="yes">Yes</option></select></td></tr>))}
      </tbody></table></div><small>An open action that blocks release holds back the reviewed records until it is closed.</small></fieldset>
      <FileChoice ids={r?.fileIds ?? []} names={names} />
    </>
  );
}
