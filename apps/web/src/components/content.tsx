import type { ReactNode } from 'react';
import { kindByType, label, type Field, type Kind } from '../lib/kinds.ts';
import type { Lookups } from '../lib/lookup.ts';
import type { Content, Fact, MappingEntry, OldRating, Value } from '../lib/types.ts';

export const Badge = ({ code }: { code: string }) => <span className={`badge ${code}`}>{label(code)}</span>;

const entriesOf = (value: Value | undefined) => (Array.isArray(value) ? (value as MappingEntry[]) : []);
const scaleNames: Record<string, string> = { severity: 'Severity', situation: 'Probability of the hazardous situation', harm: 'Probability that it leads to harm', probability: 'Probability of harm' };
const scalesFor: Record<string, string[]> = { severity: ['severity'], occurrence: ['situation', 'harm', 'probability'] };
/** What the mapping form needs besides the draft: the old ratings and the Risk Plan revision in force. */
export type MappingChoices = { ratings: OldRating[]; plan: { id: string; name: string; content: Content } | undefined };

const list = (value: Value | undefined) => (Array.isArray(value) ? value.map(String) : []);
const results: Record<string, string> = { '': 'Not decided', acceptable: 'Acceptable', not_acceptable: 'Not acceptable' };
/** The scales along the sides of a Risk Plan table. */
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
  if (!kind) return <pre>{JSON.stringify(content, null, 2)}</pre>;
  const show = (f: Field, c: Content): ReactNode => {
    const value = c[f.name];
    if (f.input === 'mapping') return entriesOf(value).map((e) => `Old ${e.rating} "${e.old}" → ${scaleNames[e.scale]!.toLowerCase()} ${e.level}`).join('\n') || <em>empty</em>;
    if (f.input === 'files') return <Files ids={list(value)} names={names} />;
    if (f.input === 'levels') return list(value).length ? list(value).map((l, i) => `${i + 1}. ${l}`).join('\n') : <em>empty</em>;
    if (value === null || value === undefined || value === '') return f.input === 'choice' ? f.options.find(([v]) => v === '')?.[1] : <em>empty</em>;
    if (f.input === 'record') return names[f.from].find((o) => o.value === value)?.text ?? String(value);
    if (f.input === 'choice') return f.options.find(([v]) => v === value)?.[1] ?? String(value);
    return String(value);
  };
  const table = (f: Field) => {
    const now = list(content[f.name]), before = previous ? list(previous[f.name]) : now, same = before.length === now.length;
    const text = (v: string | undefined) => (f.input === 'probabilities' ? (v === '0' || !v ? 'Not decided' : v) : results[v ?? '']);
    return <Grid field={f} content={content} cell={(i) => (same && before[i] !== now[i] ? <span className="changed"><del>{text(before[i])}</del> → {text(now[i])}</span> : text(now[i]))} />;
  };
  return (
    <dl>
      {kind.fields.filter((f) => f.input !== 'plan revision').map((f) => { // The facts name the revision.
        const changed = previous && JSON.stringify(previous[f.name]) !== JSON.stringify(content[f.name]), isTable = f.input === 'probabilities' || f.input === 'acceptability';
        return (
          <div key={f.name} className={`${changed ? 'changed' : ''} ${isTable ? 'wide' : ''}`}>
            <dt>{f.label}{changed && ' (changed)'}</dt>
            <dd>{isTable ? table(f) : <>{changed && <><del>{show(f, previous)}</del> → </>}{show(f, content)}</>}</dd>
          </div>
        );
      })}
      {facts.map((f) => <div key={f.label} className="fact"><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
    </dl>
  );
}

/** Form fields. `scales` is the content of the Risk Plan that ratings are chosen from. */
export function Fields({ kind, content, names, scales, mapping }: { kind: Kind; content?: Content; names: Lookups; scales?: Content | undefined; mapping?: MappingChoices | undefined }) {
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
    if (f.input === 'mapping') return mapping && <Mapping key={f.name} field={f} choices={mapping} entries={content!.riskPlanRevisionId === mapping.plan?.id ? entriesOf(stored) : []} />;
    if (f.input === 'files') return <FileChoice key={f.name} ids={list(stored)} names={names} />;
    if (f.input === 'long') control = <textarea {...common} defaultValue={String(stored ?? '')} rows={3} />;
    else if (f.input === 'levels') control = <textarea {...common} defaultValue={list(stored).join('\n')} rows={5} />;
    else if (f.input === 'choice') control = <select {...common} defaultValue={String(stored ?? f.options[0]![0])}>{f.options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;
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
/** Evidence files are always downloaded, never opened in the page. */
export const Files = ({ ids, names }: { ids: string[]; names: Lookups }) => (ids.length ? <>{ids.map((id) => <div key={id}><a href={`/files/${id}`} download>{names.files.find((f) => f.value === id)?.text ?? id}</a></div>)}</> : <em>none</em>);
export function FileChoice({ ids, names }: { ids: string[]; names: Lookups }) {
  return (
    <fieldset>
      <legend>Evidence files</legend>
      {names.files.length === 0 ? <small>None uploaded yet. Upload them under Evidence files first.</small> : <div className="choices">{names.files.map((f) => <label key={f.value}><input type="checkbox" name="fileIds" value={f.value} defaultChecked={ids.includes(f.value)} /> {f.text}</label>)}</div>}
    </fieldset>
  );
}
export const Reason = ({ text = 'Reason', name = 'reason', id }: { text?: string; name?: string; id: string }) => <div className="field"><label htmlFor={id}>{text} *</label><input id={id} name={name} required /></div>;
export const Credentials = () => (
  <>
    <div className="field"><label htmlFor="username">Username</label><input id="username" name="username" autoComplete="off" required /></div>
    <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="off" required /></div>
  </>
);
