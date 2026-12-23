'use client';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { parseText, TextError, writeText, type PictureFile } from '../lib/text.ts';
import type { TemplateBlock, TextBlock } from '../lib/types.ts';
import { TextView } from './text.tsx';

type NamedFile = PictureFile & { text: string };
/** A text area with buttons for the formatting signs, and the text as it will read below it. */
function Area({ id, name, label, help, value, onChange, files }: { id: string; name?: string; label: string; help?: string; value: string; onChange: (value: string) => void; files?: NamedFile[] }) {
  const area = useRef<HTMLTextAreaElement>(null);
  /** Changes the selected text and keeps it selected, so buttons can be combined. */
  const change = (edit: (selected: string) => string, wholeLines = false) => {
    const el = area.current!, end = wholeLines && value.indexOf('\n', el.selectionEnd) >= 0 ? value.indexOf('\n', el.selectionEnd) : wholeLines ? value.length : el.selectionEnd;
    const start = wholeLines ? value.lastIndexOf('\n', el.selectionStart - 1) + 1 : el.selectionStart, text = edit(value.slice(start, end));
    flushSync(() => onChange(value.slice(0, start) + text + value.slice(end))); // At once, so that text typed next cannot meet an old selection.
    el.focus(); el.setSelectionRange(start, start + text.length);
  };
  const lines = (mark: (i: number) => string) => () => change((s) => s.split('\n').map((l, i) => `${mark(i)}${l.replace(/^(?:[-•]|\d{1,3}[.)])\s+/u, '')}`).join('\n'), true);
  const around = (mark: string) => () => change((s) => (s.trim() ? s.split('\n').map((l) => l.replace(/^(\s*)(.*?)(\s*)$/, (_, a: string, m: string, b: string) => (m ? `${a}${mark}${m}${mark}${b}` : l))).join('\n') : `${mark}text${mark}`));
  let shown: TextBlock[] | string;
  try { shown = parseText(value, files ?? []); } catch (e) { if (!(e instanceof TextError)) throw e; shown = e.message; }
  return (
    <div className="field editor">
      <label htmlFor={id}>{label}</label>
      <div className="tools" role="group" aria-label={`Formatting of ${label}`}>
        <button type="button" className="quiet" onClick={around('**')}>Bold</button><button type="button" className="quiet" onClick={around('*')}>Italic</button>
        <button type="button" className="quiet" onClick={lines(() => '- ')}>List</button><button type="button" className="quiet" onClick={lines((i) => `${i + 1}. `)}>Numbered list</button>
        {files && files.length > 0 && (
          <select aria-label={`Insert a picture into ${label}`} value="" onChange={(e) => { const key = e.target.value; change((s) => `${s}\n[picture ${key}: Caption]\n`); }}>
            <option value="">Insert a picture…</option>{files.map((f) => <option key={f.id} value={f.key}>{f.text}</option>)}
          </select>
        )}
      </div>
      <textarea ref={area} id={id} name={name} value={value} onChange={(e) => onChange(e.target.value)} rows={Math.min(20, Math.max(4, value.split('\n').length + 1))} aria-describedby={help ? `${id}-help` : undefined} />
      {help && <small id={`${id}-help`}>{help}</small>}
      {typeof shown === 'string' ? <p className="error" role="status">{shown}</p> : shown.length > 0 && <div className="reads"><small>Reads as</small><TextView blocks={shown} newTab /></div>}
    </div>
  );
}

export function TextEditor({ place, label, help, required, content, files }: { place: string; label: string; help: string; required: boolean; content: TextBlock[]; files: NamedFile[] }) {
  const [value, setValue] = useState(() => writeText(content, files));
  return <><input type="hidden" name="textPlace" value={place} /><Area id={`text-${place}`} name="textBody" label={`${label}${required ? ' *' : ''}`} help={help} value={value} onChange={setValue} files={files} /></>;
}

type Draft = { key: number; id: string | null } & ({ type: 'heading'; text: string; level: 1 | 2 } | { type: 'fixed'; content: string } | { type: 'text'; label: string; help: string; required: boolean } | { type: 'table'; table: string });
/** The parts of a template in order. Identifiers are kept, so documents keep their texts. */
export function TemplateParts({ name, parts, tables }: { name: string; parts: TemplateBlock[]; tables: { value: string; text: string }[] }) {
  const [drafts, setDrafts] = useState<Draft[]>(() => parts.map((p, key) => (p.type === 'fixed' ? { ...p, key, content: writeText(p.content, []) } : { ...p, key })));
  const next = useRef(parts.length);
  const add = (d: Record<string, unknown>) => setDrafts((all) => [...all, { key: next.current++, id: null, ...d } as Draft]);
  const set = (key: number, change: Partial<Record<string, unknown>>) => setDrafts((all) => all.map((d) => (d.key === key ? { ...d, ...change } as Draft : d)));
  const move = (i: number, by: number) => setDrafts((all) => { const to = [...all], [d] = to.splice(i, 1); to.splice(i + by, 0, d!); return to; });
  return (
    <fieldset>
      <legend>Parts</legend>
      <input type="hidden" name={name} value={JSON.stringify(drafts.map(({ key: _, ...d }) => d))} />
      {drafts.length === 0 && <p className="soft">Add headings, fixed wording, places where authors write, and tables from records.</p>}
      {drafts.map((d, i) => {
        const n = `Part ${i + 1}`, id = `part-${d.key}`;
        return (
          <div key={d.key} className="card" role="group" aria-label={n}>
            <div className="top"><b>{n}: {d.type === 'heading' ? 'heading' : d.type === 'fixed' ? 'fixed wording' : d.type === 'table' ? 'table from records' : 'place for text'}</b>
              <div className="tools">
                <button type="button" className="quiet" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move part ${i + 1} up`}>Up</button><button type="button" className="quiet" disabled={i === drafts.length - 1} onClick={() => move(i, 1)} aria-label={`Move part ${i + 1} down`}>Down</button>
                <button type="button" className="quiet" onClick={() => setDrafts((all) => all.filter((x) => x.key !== d.key))} aria-label={`Remove part ${i + 1}`}>Remove</button>
              </div>
            </div>
            {d.type === 'heading' && <><div className="field"><label htmlFor={id}>Heading</label><input id={id} value={d.text} onChange={(e) => set(d.key, { text: e.target.value })} /></div>
              <div className="field"><label htmlFor={`${id}-level`}>Level</label><select id={`${id}-level`} value={d.level} onChange={(e) => set(d.key, { level: Number(e.target.value) })}><option value={1}>Heading</option><option value={2}>Subheading</option></select></div></>}
            {d.type === 'fixed' && <Area id={id} label="Fixed wording" value={d.content} onChange={(content) => set(d.key, { content })} />}
            {d.type === 'table' && <div className="field"><label htmlFor={id}>Table</label><select id={id} value={d.table} onChange={(e) => set(d.key, { table: e.target.value })}>{tables.map((t) => <option key={t.value} value={t.value}>{t.text}</option>)}</select><small>It shows every current record of the product. Authors cannot leave one out.</small></div>}
            {d.type === 'text' && <><div className="field"><label htmlFor={id}>What authors write here</label><input id={id} value={d.label} onChange={(e) => set(d.key, { label: e.target.value })} /></div>
              <div className="field"><label htmlFor={`${id}-help`}>Help for authors</label><input id={`${id}-help`} value={d.help} onChange={(e) => set(d.key, { help: e.target.value })} /></div>
              <label className="check"><input type="checkbox" checked={d.required} onChange={(e) => set(d.key, { required: e.target.checked })} /> Required</label></>}
          </div>
        );
      })}
      <div className="tools">
        <button type="button" className="quiet" onClick={() => add({ type: 'heading', text: '', level: 1 })}>Add heading</button><button type="button" className="quiet" onClick={() => add({ type: 'fixed', content: '' })}>Add fixed wording</button>
        <button type="button" className="quiet" onClick={() => add({ type: 'text', label: '', help: '', required: true })}>Add place for text</button>
        {tables.length > 0 && <button type="button" className="quiet" onClick={() => add({ type: 'table', table: (tables.find((t) => !drafts.some((d) => d.type === 'table' && d.table === t.value)) ?? tables[0]!).value })}>Add table</button>}
      </div>
    </fieldset>
  );
}
