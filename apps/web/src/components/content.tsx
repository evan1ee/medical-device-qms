import { kindByType, label, type Kind } from '../lib/kinds.ts';
import type { Lookups } from '../lib/lookup.ts';
import type { Content, Value } from '../lib/types.ts';

export const Badge = ({ code }: { code: string }) => <span className={`badge ${code}`}>{label(code)}</span>;

/** All fields of one revision. With `previous`, changed fields show the old value too. */
export function ContentView({ type, content, previous, names }: { type: string; content: Content; previous?: Content | undefined; names: Lookups }) {
  const kind = kindByType(type);
  if (!kind) return <pre>{JSON.stringify(content, null, 2)}</pre>;
  const show = (value: Value | undefined) => (value === null || value === undefined || value === '' ? <em>empty</em> : [...names.products, ...names.parts].find((o) => o.value === value)?.text ?? String(value));
  return (
    <dl>
      {kind.fields.map((f) => {
        const changed = previous && previous[f.name] !== content[f.name];
        return (
          <div key={f.name} className={changed ? 'changed' : ''}>
            <dt>{f.label}{changed && ' (changed)'}</dt>
            <dd>{changed && <><del>{show(previous[f.name])}</del> → </>}{show(content[f.name])}</dd>
          </div>
        );
      })}
    </dl>
  );
}

export function Fields({ kind, content, names }: { kind: Kind; content?: Content; names: Lookups }) {
  return kind.fields.map((f) => {
    const value = String(content?.[f.name] ?? ''), help = f.help ? `${f.name}-help` : undefined;
    const common = { id: f.name, name: f.name, defaultValue: value, required: f.required, 'aria-describedby': help };
    return (
      <div key={f.name} className="field">
        <label htmlFor={f.name}>{f.label}{f.required && ' *'}</label>
        {f.input === 'long' ? <textarea {...common} rows={3} />
          : f.input === 'products' || f.input === 'parts' ? <select {...common}><option value="">{f.required ? 'Choose…' : 'None'}</option>{names[f.input].map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}</select>
          : <input {...common} inputMode={f.input === 'number' ? 'decimal' : undefined} />}
        {f.help && <small id={help}>{f.help}</small>}
      </div>
    );
  });
}
export const Reason = ({ text = 'Reason', name = 'reason', id }: { text?: string; name?: string; id: string }) => <div className="field"><label htmlFor={id}>{text} *</label><input id={id} name={name} required /></div>;
