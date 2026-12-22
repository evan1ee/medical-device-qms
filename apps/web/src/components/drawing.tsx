'use client';
import { useState } from 'react';
import type { FileOption } from '../lib/lookup.ts';
import type { Drawing } from '../lib/types.ts';

/** The drawing, its CAD files and the author's statement. Choosing another file takes the statement back, because it was about other files. */
export function DrawingFields({ name, stored, files }: { name: string; stored: Drawing | null; files: FileOption[] }) {
  const [d, setD] = useState<Drawing>(stored ?? { fileId: null, cadFileIds: [], madeFromCad: false });
  const choose = (change: Partial<Drawing>) => setD((now) => ({ ...now, ...change, madeFromCad: false }));
  const pdfs = files.filter((f) => f.kind === 'pdf'), cad = files.filter((f) => f.kind === 'cad');
  return (
    <fieldset>
      <legend>Drawing</legend>
      <input type="hidden" name={name} value={JSON.stringify(d)} />
      <div className="field"><label htmlFor="drawing-pdf">Drawing as a PDF</label><select id="drawing-pdf" value={d.fileId ?? ''} onChange={(e) => choose({ fileId: e.target.value || null })}><option value="">None</option>{pdfs.map((f) => <option key={f.value} value={f.value}>{f.text}</option>)}</select><small>This is what is approved. Upload it under Stored files first.</small></div>
      {cad.length === 0 ? <small>No CAD file is uploaded yet.</small> : <><b>CAD files</b><div className="choices" role="group" aria-label="CAD files">{cad.map((f) => <label key={f.value}><input type="checkbox" checked={d.cadFileIds.includes(f.value)} onChange={(e) => choose({ cadFileIds: e.target.checked ? [...d.cadFileIds, f.value] : d.cadFileIds.filter((x) => x !== f.value) })} /> {f.text}</label>)}</div></>}
      {d.fileId && d.cadFileIds.length > 0 && <label className="check"><input type="checkbox" checked={d.madeFromCad} onChange={(e) => setD({ ...d, madeFromCad: e.target.checked })} /> I confirm that this PDF was made from exactly these CAD files</label>}
    </fieldset>
  );
}
