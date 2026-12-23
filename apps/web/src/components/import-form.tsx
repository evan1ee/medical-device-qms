'use client';
import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from 'react';
import { importRecords } from '../app/actions.ts';
import { label } from '../lib/labels.ts';
import type { Preview } from '../lib/types.ts';
import { Problems } from './problems.tsx';

/** Shows what a file would do first. Importing sends the same file again, with the hash of the preview. */
export function ImportForm({ children }: { children: ReactNode }) {
  const [state, dispatch, pending] = useActionState(importRecords, {});
  const [changed, setChanged] = useState(false);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    setChanged(false);
    startTransition(() => dispatch(data));
  };
  const preview = changed ? undefined : state.preview, records = preview?.records.length ?? 0;
  return (
    <form onSubmit={onSubmit} onChange={() => setChanged(true)}>
      {children}
      {state.error && !changed && <p role="alert" className="error">{state.error}</p>}
      <Problems problems={(!changed && state.problems) || []} />
      <button name="previewHash" value="" className={preview?.hash ? 'quiet' : ''} disabled={pending}>{pending ? 'Working…' : 'Preview'}</button>
      {preview && <PreviewView preview={preview} />}
      {preview?.hash && <button name="previewHash" value={preview.hash} disabled={pending}>{pending ? 'Working…' : `Import ${records} ${records === 1 ? 'record' : 'records'}`}</button>}
    </form>
  );
}

function PreviewView({ preview: { problems, records, existing, hash } }: { preview: Preview }) {
  const converted = records.flatMap((r) => r.fields.filter((f) => f.conversion).map((f) => ({ ...f, sheet: r.sheet })));
  // A stored code is shown the way the screens name it.
  const shown = (f: { value: string; conversion: string | null }) => (f.conversion === 'choice' ? label(f.value) : f.value);
  return (
    <div className="preview" role="region" aria-label="Preview">
      <h3>Preview</h3>
      {hash ? <p className="ok">No errors. Nothing is stored yet.</p> : <p role="alert" className="error">This file cannot be imported yet. Correct {problems.length === 1 ? 'one error' : `${problems.length} errors`} and preview it again.</p>}
      <Problems problems={problems} />
      {records.length > 0 && <>
        <h3>{hash ? 'Records to create' : 'Records found'} ({records.length})</h3>
        <p className="soft">Each record gets a new number when it is imported. Open a row to see every value and where it comes from.</p>
        {records.map((r) => (
          <details key={`${r.sheet}${r.row}`}><summary>{r.sheet}, row {r.row}: {r.oldNumber} {r.title.slice(0, 100)}</summary>
            <p>Source: {r.source.document}, revision {r.source.documentRevision}, {r.source.place}</p>
            {r.links.length > 0 && <ul>{r.links.map((l, i) => <li key={i}>{l.title}: {l.to.from === 'file' ? `${l.to.number} ${l.to.title} (this file, sheet ${l.to.sheet}, row ${l.to.row})` : `${l.to.key} ${l.to.title} (already in the system)`}</li>)}</ul>}
            <div className="scroll"><table><thead><tr><th>Cell</th><th>Field</th><th>In the file</th><th>Imported as</th></tr></thead>
              <tbody>{r.fields.map((f) => <tr key={f.key}><td>{f.cell}</td><td>{f.title}</td><td>{f.written}</td><td>{shown(f)}</td></tr>)}</tbody></table></div>
          </details>))}
        <h3>Existing records to link ({existing.length})</h3>
        {existing.length === 0 ? <p className="soft">None. All links stay within this file.</p> : (
          <div className="scroll"><table><thead><tr><th>Number</th><th>Record</th><th>Revision</th><th>Linked from</th></tr></thead>
            <tbody>{existing.map((e) => <tr key={e.itemId}><td><a href={`/items/${e.itemId}`} target="_blank" rel="noreferrer">{e.key}</a></td><td>{e.title}</td><td>{e.label}, {label(e.status).toLowerCase()}</td><td>{e.usedBy.map((u) => `${u.sheet} row ${u.row}`).join(', ')}</td></tr>)}</tbody></table></div>
        )}
        <h3>Converted values ({converted.length})</h3>
        {converted.length === 0 ? <p className="soft">None. Every value is imported as written.</p> : (
          <details><summary>Show converted values</summary><div className="scroll"><table><thead><tr><th>Sheet</th><th>Cell</th><th>Field</th><th>In the file</th><th>Imported as</th><th>Change</th></tr></thead>
            <tbody>{converted.map((f) => <tr key={f.sheet + f.cell}><td>{f.sheet}</td><td>{f.cell}</td><td>{f.title}</td><td>{f.written}</td><td>{shown(f)}</td><td>{label(f.conversion!)}</td></tr>)}</tbody></table></div></details>
        )}
      </>}
    </div>
  );
}
