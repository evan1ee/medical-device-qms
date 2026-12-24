import { numberTypeNames, type NumberType } from '../lib/types.ts';

export function TypeChoice({ id, value }: { id: string; value?: NumberType }) {
  return (
    <div className="field"><label htmlFor={id}>Type *</label>
      <select id={id} name="type" defaultValue={value ?? ''} required>{!value && <option value="">Choose…</option>}{Object.entries(numberTypeNames).map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select>
    </div>
  );
}
