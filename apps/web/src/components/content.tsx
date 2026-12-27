import type { ReactNode } from 'react';
import { kindByType, label, type Field, type Kind } from '../lib/kinds.ts';
import type { Lookups } from '../lib/lookup.ts';
import { pictureFiles } from '../lib/text.ts';
import type { BomLine, Content, Procedure, DocumentText, Drawing, Fact, MappingEntry, MarketFile, MarketProfile, MarketRequirements, OldRating, Outline, Plan, ProductMarket, ReleaseDecision, RosterEntry, EvidenceReview, TemplateBlock, Value } from '../lib/types.ts';
import { PlanContent } from './change-plan.tsx';
import { factRows, RiskBadge, StatusBadge } from './status.tsx';
import { DecisionContent, ReviewContent } from './change-release.tsx';
import { MarketFileView, RequirementsFields, RequirementsView } from './markets.tsx';
import { DrawingFields } from './drawing.tsx';
import { ProcedureEditor } from './procedure-editor.tsx';
import { ProcedureView } from './procedure.tsx';
import { RosterView } from './roster.tsx';
import { TemplateParts, TextEditor } from './text-editor.tsx';
import { TemplateChanges, TextChanges } from './text.tsx';

export const Badge = ({ code }: { code: string }) => <StatusBadge code={code}>{label(code)}</StatusBadge>;

const entriesOf = (value: Value | undefined) => (Array.isArray(value) ? (value as MappingEntry[]) : []);
const scaleNames: Record<string, string> = { severity: 'Severity', situation: 'Probability of the hazardous situation', harm: 'Probability that it leads to harm', probability: 'Probability of harm' };
const scalesFor: Record<string, string[]> = { severity: ['severity'], occurrence: ['situation', 'harm', 'probability'] };
export type MappingChoices = { ratings: OldRating[]; plan: { id: string; name: string; content: Content } | undefined };

const list = (value: Value | undefined) => (Array.isArray(value) ? value.map(String) : []);
const results: Record<string, string> = { '': 'Not decided', acceptable: 'Acceptable', not_acceptable: 'Not acceptable' };
const sides = (f: Field, c: Content) => (f.input === 'probabilities' ? { rows: list(c.situationLevels), columns: list(c.harmLevels), corner: 'Situation \\ leads to harm' } : { rows: list(c.severityLevels), columns: list(c.probabilityLevels), corner: 'Severity \\ probability of harm' });

function Grid({ field, content, cell }: { field: Field; content: Content; cell: (index: number, name: string) => ReactNode }) {
  const { rows, columns, corner } = sides(field, content);
  if (!rows.length || !columns.length) return <em>Save the levels first</em>;
  return (
    <div className="scroll"><table className="grid">
      <thead><tr><th>{corner}</th>{columns.map((c, i) => <th key={i} scope="col">{i + 1}. {c}</th>)}</tr></thead>
      <tbody>{rows.map((r, y) => <tr key={y}><th scope="row">{y + 1}. {r}</th>{columns.map((_, x) => <td key={x}>{cell(y * columns.length + x, `${field.label}: row ${y + 1}, column ${x + 1}`)}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

/** All fields of one revision and the results calculated from them. With `previous`, changed fields show the old value too. */
export function ContentView({ type, content, facts = [], previous, names }: { type: string; content: Content; facts?: Fact[]; previous?: Content | undefined; names: Lookups }) {
  const kind = kindByType(type);
  if (type === 'change.plan') return <PlanContent plan={content as unknown as Plan} previous={previous as unknown as Plan | undefined} />;
  if (type === 'change.review') return <ReviewContent review={content as unknown as EvidenceReview} previous={previous as unknown as EvidenceReview | undefined} />;
  if (type === 'change.release_decision') return <DecisionContent decision={content as unknown as ReleaseDecision} previous={previous as unknown as ReleaseDecision | undefined} />;
  if (type === 'access.approver_roster') return <RosterView entries={content as unknown as RosterEntry[]} previous={previous as unknown as RosterEntry[] | undefined} />;
  if (type === 'regulatory.market_file') return <MarketFileView file={content as unknown as MarketFile} previous={previous as unknown as MarketFile | undefined} />;
  if (!kind) return <pre>{JSON.stringify(content, null, 2)}</pre>;
  const show = (f: Field, c: Content): ReactNode => {
    const value = c[f.name];
    if (f.input === 'mapping') return entriesOf(value).map((e) => `Old ${e.rating} "${e.old}" → ${scaleNames[e.scale]!.toLowerCase()} ${e.level}`).join('\n') || <em>empty</em>;
    if (f.input === 'files') return <Files ids={list(value)} names={names} />;
    if (f.input === 'file') return <Files ids={value ? [String(value)] : []} names={names} />;
    if (f.input === 'drawing') return <DrawingView drawing={value as Drawing | null | undefined} names={names} />;
    if (f.input === 'check') return value ? 'Yes' : 'No';
    if (f.input === 'levels') return list(value).length ? list(value).map((l, i) => `${i + 1}. ${l}`).join('\n') : <em>empty</em>;
    if (f.input === 'bom lines') return ((value ?? []) as BomLine[]).map((l) => `${l.quantity} ${l.unit} ${names.parts.find((p) => p.value === l.partItemId)?.text ?? l.partItemId}${l.note && ` (${l.note})`}`.replace(/  +/g, ' ')).join('\n') || <em>empty</em>;
    if (f.input === 'markets') return ((value ?? []) as ProductMarket[]).map((m) => marketText(names.markets, m)).join('\n') || <em>none chosen</em>;
    if (f.input === 'market') return names.markets.find((m) => m.code === value)?.name ?? String(value);
    if (type === 'risk.evaluation' && f.name === 'result' && value) return <RiskBadge verdict={results[String(value)] ?? String(value)} />;
    if (value === null || value === undefined || value === '') return f.input === 'choice' ? f.options.find(([v]) => v === '')?.[1] : <em>empty</em>;
    if (f.input === 'record') return names[f.from].find((o) => o.value === value)?.text ?? String(value);
    if (f.input === 'choice') return f.options.find(([v]) => v === value)?.[1] ?? String(value);
    return String(value);
  };
  const table = (f: Field) => {
    const now = list(content[f.name]), before = previous ? list(previous[f.name]) : now, same = before.length === now.length;
    const text = (v: string | undefined): ReactNode => (f.input === 'probabilities' ? (v === '0' || !v ? 'Not decided' : v) : v ? <RiskBadge verdict={results[v]!} /> : results['']);
    return <Grid field={f} content={content} cell={(i) => (same && before[i] !== now[i] ? <span className="changed"><del>{text(before[i])}</del> → {text(now[i])}</span> : text(now[i]))} />;
  };
  const written = (f: Field) => (f.input === 'requirements' ? <RequirementsView content={content as unknown as MarketRequirements} previous={previous as unknown as MarketRequirements | undefined} /> : f.input === 'procedure' ? <ProcedureView now={content as unknown as Procedure} before={previous as unknown as Procedure | undefined} kinds={names.recordKinds} /> : f.input === 'texts'
    ? <TextChanges now={content[f.name] as DocumentText[]} before={previous?.[f.name] as DocumentText[] | undefined} files={pictureFiles(names.files)} />
    : <TemplateChanges now={content[f.name] as TemplateBlock[]} before={previous?.[f.name] as TemplateBlock[] | undefined} tables={names.tables} />);
  return (
    <dl>
      {kind.fields.filter((f) => f.input !== 'plan revision' && f.input !== 'template' && f.input !== 'with the procedure').map((f) => { // The facts name the revision.
        const changed = previous && JSON.stringify(previous[f.name]) !== JSON.stringify(content[f.name]), isTable = f.input === 'probabilities' || f.input === 'acceptability', isWritten = f.input === 'requirements' || f.input === 'texts' || f.input === 'template parts' || f.input === 'procedure';
        return (
          <div key={f.name} className={`${changed ? 'changed' : ''} ${isTable || isWritten ? 'wide' : ''}`}>
            <dt>{f.input === 'procedure' ? 'Sections, questions and activities' : f.label}{changed && ' (changed)'}</dt>
            <dd>{isTable ? table(f) : isWritten ? written(f) : <>{changed && <><del>{show(f, previous)}</del> → </>}{show(f, content)}</>}</dd>
          </div>
        );
      })}
      {factRows(facts)}
    </dl>
  );
}

export function Fields({ kind, content, names, scales, mapping, outline }: { kind: Kind; content?: Content; names: Lookups; scales?: Content | undefined; mapping?: MappingChoices | undefined; outline?: Outline | undefined }) {
  return kind.fields.filter((f) => content || !f.later).map((f) => {
    const stored = content?.[f.name], help = f.help ? `${f.name}-help` : undefined;
    const common = { id: f.name, name: f.name, required: f.required, 'aria-describedby': help };
    let control: ReactNode;
    if (f.input === 'probabilities' || f.input === 'acceptability') {
      const cells = list(stored), choices = f.input === 'acceptability' ? Object.entries(results) : [['0', 'Not decided'], ...list(content!.probabilityLevels).map((l, i) => [String(i + 1), `${i + 1}. ${l}`])];
      return (
        <fieldset key={f.name}>
          <legend>{f.label}</legend>
          <Grid field={f} content={content!} cell={(i, name) => <select name={f.name} aria-label={name} defaultValue={cells[i]}>{choices.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>} />
          {f.help && <small>{f.help}</small>}
        </fieldset>
      );
    }
    if (f.input === 'plan revision') return mapping?.plan ? <div key={f.name} className="field"><span>{f.label}: {mapping.plan.name}</span><input type="hidden" name={f.name} value={mapping.plan.id} />{stored !== mapping.plan.id && <p role="alert" className="error">The Risk Plan changed since this mapping was saved. Choose every level again.</p>}</div> : null;
    if (f.input === 'procedure') return <ProcedureEditor key={f.name} stored={content as unknown as Procedure} kinds={names.recordKinds} />;
    if (f.input === 'with the procedure') return null;
    if (f.input === 'bom lines') return <BomLines key={f.name} lines={(stored ?? []) as BomLine[]} parts={names.parts} />;
    if (f.input === 'markets') return <MarketFields key={f.name} help={f.help} chosen={(stored ?? []) as ProductMarket[]} markets={names.markets} />;
    if (f.input === 'market') return <div key={f.name} className="field"><span>{f.label}: {names.markets.find((m) => m.code === stored)?.name ?? String(stored ?? '')}</span></div>;
    if (f.input === 'requirements') return <RequirementsFields key={f.name} content={content as unknown as MarketRequirements} />;
    if (f.input === 'market answers') return null;
    if (f.input === 'template parts') return <TemplateParts key={f.name} name={f.name} parts={(stored ?? []) as TemplateBlock[]} tables={names.tables} />;
    if (f.input === 'texts') return outline && <Texts key={f.name} outline={outline} names={names} />;
    if (f.input === 'mapping') return mapping && <Mapping key={f.name} field={f} choices={mapping} entries={content!.riskPlanRevisionId === mapping.plan?.id ? entriesOf(stored) : []} />;
    if (f.input === 'drawing') return <DrawingFields key={f.name} name={f.name} stored={(stored ?? null) as Drawing | null} files={names.files} />;
    if (f.input === 'check') return <label key={f.name} className="check"><input type="checkbox" name={f.name} defaultChecked={stored === true} /> {f.label}</label>;
    if (f.input === 'files') return <FileChoice key={f.name} ids={list(stored)} names={names} />;
    if (f.input === 'long') control = <textarea {...common} defaultValue={String(stored ?? '')} rows={3} />;
    else if (f.input === 'levels') control = <textarea {...common} defaultValue={list(stored).join('\n')} rows={5} />;
    else if (f.input === 'choice') control = <select {...common} defaultValue={String(stored ?? f.options[0]![0])}>{f.options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;
    else if (f.input === 'template') control = outline
      ? <select {...common} defaultValue={outline.template.revisionId}><option value={outline.template.revisionId}>{outline.template.name}</option>{outline.newer && <option value={outline.newer.revisionId}>Take over revision {outline.newer.label}</option>}</select>
      : <select {...common} defaultValue=""><option value="">{names.templates.length ? 'Choose…' : 'No template is released yet'}</option>{names.templates.map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}</select>;
    else if (f.input === 'file') control = <select {...common} defaultValue={String(stored ?? '')}><option value="">None</option>{names.files.filter((o) => o.kind !== 'cad').map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}</select>;
    else if (f.input === 'date') control = <input {...common} type="date" defaultValue={String(stored ?? '')} />;
    // The stored number stays selectable even if it is not in the register, so saving never changes it unnoticed.
    else if (f.input === 'part number') control = <select {...common} defaultValue={String(stored ?? '')}><option value="">Choose…</option>{names.numbers.map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}{stored && !names.numbers.some((o) => o.value === stored) ? <option value={String(stored)}>{String(stored)}</option> : null}</select>;
    else if (f.input === 'record') control = <select {...common} defaultValue={String(stored ?? '')}><option value="">{f.required ? 'Choose…' : 'None'}</option>{names[f.from].map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}</select>;
    else if (f.input === 'rating') {
      const levels = list(scales?.[f.scale]), current = stored === null || stored === undefined ? '' : String(stored);
      control = (
        <select {...common} defaultValue={current}>
          <option value="">{levels.length ? 'Not rated' : 'Needs a Risk Plan with levels'}</option>
          {levels.map((l, i) => <option key={i} value={i + 1}>{i + 1}. {l}</option>)}
          {current && Number(current) > levels.length && <option value={current}>{current}, not on the current scale</option>}
        </select>
      );
    } else control = <input {...common} defaultValue={String(stored ?? '')} inputMode={f.input === 'number' ? 'decimal' : f.input === 'count' ? 'numeric' : undefined} />;
    return <div key={f.name} className="field"><label htmlFor={f.name}>{f.label}{f.required && ' *'}</label>{control}{f.help && <small id={help}>{f.help}</small>}</div>;
  });
}
export const marketText = (all: MarketProfile[], { market, deviceClass, route }: ProductMarket) => { const m = all.find((x) => x.code === market); return `${m?.name ?? market}: ${m?.paths.find((p) => p.deviceClass === deviceClass && p.route === route)?.name ?? 'class and route not decided'}`; };
/** One choice for each market, so nobody can combine a class with a route that the law does not open for it. */
function MarketFields({ chosen, markets, help }: { chosen: ProductMarket[]; markets: MarketProfile[]; help: string | undefined }) {
  return (
    <fieldset>
      <legend>Markets</legend>
      {markets.map((m) => { const c = chosen.find((x) => x.market === m.code); return (
        <div key={m.code} className="field"><label htmlFor={`market-${m.code}`}>{m.name}</label><select id={`market-${m.code}`} name="marketPath" defaultValue={c ? `${c.market}|${c.deviceClass}|${c.route}` : ''}>
          <option value="">Not for this market</option><option value={`${m.code}||`}>For this market, class and route not decided</option>{m.paths.map((p) => <option key={p.name} value={`${m.code}|${p.deviceClass}|${p.route}`}>{p.name}</option>)}
        </select><small>{m.law}</small></div>); })}
      {help && <small>{help}</small>}
    </fieldset>
  );
}
/** The value is text, so 0.1 stays 0.1. */
function BomLines({ lines, parts }: { lines: BomLine[]; parts: { value: string; text: string }[] }) {
  return (
    <fieldset className="rows">
      <legend>Parts</legend>
      <div className="scroll"><table><thead><tr><th>Part</th><th>Quantity</th><th>Unit</th><th>Note</th></tr></thead><tbody>
        {[...lines, ...Array.from({ length: 3 }, () => ({ partItemId: '', quantity: '', unit: '', note: '' }))].map((l, i) => (
          <tr key={i}><td><select name="part" aria-label={`Part ${i + 1}`} defaultValue={l.partItemId}><option value="">None</option>{parts.map((p) => <option key={p.value} value={p.value}>{p.text}</option>)}</select></td>
            <td><input name="quantity" inputMode="decimal" aria-label={`Quantity ${i + 1}`} defaultValue={l.quantity} /></td><td><input name="unit" aria-label={`Unit ${i + 1}`} defaultValue={l.unit} /></td><td><input name="lineNote" aria-label={`Note ${i + 1}`} defaultValue={l.note} /></td></tr>))}
      </tbody></table></div>
      <small>Save to get more rows. To remove a part, choose None.</small>
    </fieldset>
  );
}
/** One text area for each place in the template, and for texts that lost their place. */
function Texts({ outline, names }: { outline: Outline; names: Lookups }) {
  const files = pictureFiles(names.files);
  return (
    <fieldset>
      <legend>Texts</legend>
      <p className="soft">Every line is a paragraph. Start a line with “- ” or “1. ” for a list. Name a record in square brackets, such as [DI-012].</p>
      {outline.places.map((p) => <TextEditor key={p.id} place={p.id} label={p.label} help={p.help} required={p.required} content={p.content} files={files} />)}
      {outline.leftover.map((t) => <TextEditor key={t.blockId} place={t.blockId} label={`${t.label} (no longer in the template)`} help="Move this text to another place, then empty this field." required={false} content={t.content} files={files} />)}
    </fieldset>
  );
}
/** One choice for each different old rating. The value carries the exact old text, which a text field could change. */
function Mapping({ field, choices: { ratings, plan }, entries }: { field: Field; choices: MappingChoices; entries: MappingEntry[] }) {
  if (!plan) return <p role="alert" className="error">This product has no released Risk Plan. Release it first.</p>;
  if (ratings.length === 0) return <p className="soft">No old severity or occurrence ratings were imported into this FMEA.</p>;
  const code = ({ rating, old, scale, level }: MappingEntry) => JSON.stringify({ rating, old, scale, level });
  return (
    <fieldset>
      <legend>{field.label}</legend>
      <div className="scroll"><table><thead><tr><th>Old rating</th><th>Lines</th><th>Corresponds to</th></tr></thead><tbody>
        {ratings.map((r) => {
          const now = entries.find((e) => e.rating === r.rating && e.old === r.old), name = `Old ${r.rating} "${r.old}"`;
          return (
            <tr key={name}><td className="exact">{name}</td><td>{r.lines}</td><td><select name={field.name} aria-label={name} defaultValue={now ? code(now) : ''}>
              <option value="">Unresolved</option>
              {scalesFor[r.rating]!.map((scale) => <optgroup key={scale} label={scaleNames[scale]!}>{list(plan.content[`${scale}Levels`]).map((l, i) => <option key={i} value={code({ rating: r.rating, old: r.old, scale, level: i + 1 })}>{i + 1}. {l}</option>)}</optgroup>)}
            </select></td></tr>
          );
        })}
      </tbody></table></div>
      {field.help && <small>{field.help}</small>}
    </fieldset>
  );
}
export const Files = ({ ids, names }: { ids: string[]; names: Lookups }) => (ids.length ? <>{ids.map((id) => <div key={id}><a href={`/files/${id}`} download>{names.files.find((f) => f.value === id)?.text ?? id}</a></div>)}</> : <em>none</em>);
/** Reviewers open the PDF. The CAD files are named so that they can be found again. */
function DrawingView({ drawing: d, names }: { drawing: Drawing | null | undefined; names: Lookups }) {
  if (!d) return <em>empty</em>;
  return <>PDF: <Files ids={d.fileId ? [d.fileId] : []} names={names} />{d.cadFileIds.length > 0 && <>CAD: <Files ids={d.cadFileIds} names={names} />{d.madeFromCad ? 'The author confirms that the PDF was made from exactly these CAD files.' : 'The author has not confirmed that the PDF was made from these CAD files.'}</>}</>;
}
export function FileChoice({ ids, names }: { ids: string[]; names: Lookups }) {
  const files = names.files.filter((f) => f.kind !== 'cad');
  return (
    <fieldset>
      <legend>Evidence files</legend>
      {files.length === 0 ? <small>None uploaded yet. Upload them under Stored files first.</small> : <div className="choices">{files.map((f) => <label key={f.value}><input type="checkbox" name="fileIds" value={f.value} defaultChecked={ids.includes(f.value)} /> {f.text}</label>)}</div>}
    </fieldset>
  );
}
export const Reason = ({ text = 'Reason', name = 'reason', id }: { text?: string; name?: string; id: string }) => <div className="field"><label htmlFor={id}>{text} *</label><input id={id} name={name} required /></div>;
export const Credentials = () => (
  <>
    <div className="field"><label htmlFor="username">Username</label><input id="username" name="username" spellCheck={false} autoCapitalize="none" autoComplete="off" required /></div>
    <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="off" required /></div>
  </>
);
