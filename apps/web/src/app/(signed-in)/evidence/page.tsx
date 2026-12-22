import { ActionForm } from '../../../components/action-form.tsx';
import { get } from '../../../lib/api.ts';
import { time } from '../../../lib/kinds.ts';
import type { EvidenceFile } from '../../../lib/types.ts';
import { uploadFile } from '../../actions.ts';

export default async function Evidence() {
  const files = await get<EvidenceFile[]>('evidence-files');
  const replacement = (f: EvidenceFile) => files.find((x) => x.replacesFileId === f.id);
  return (
    <>
      <h1>Evidence files</h1>
      <section className="scroll">
        {files.length === 0 ? <p className="soft">No files yet.</p> : (
          <table><thead><tr><th>Number</th><th>File</th><th>What it is</th><th>Where it comes from</th><th>Uploaded</th></tr></thead>
            <tbody>{files.map((f) => <tr key={f.id}><td>{f.key}</td><td><a href={`/files/${f.id}`} download>{f.name}</a>{replacement(f) && <><br /><small>Replaced by {replacement(f)!.key}: {replacement(f)!.replacementReason}</small></>}</td><td>{f.description}</td><td>{f.origin}</td><td>{time(f.uploadedAt)}</td></tr>)}</tbody></table>
        )}
      </section>
      <section>
        <h2>Upload a file</h2>
        <p className="soft">The original is kept unchanged and cannot be deleted. Remove personal and patient data first.</p>
        <ActionForm action={uploadFile} submit="Upload">
          <div className="field"><label htmlFor="file">File, up to 25 MB *</label><input id="file" name="file" type="file" required /></div>
          <div className="field"><label htmlFor="description">What it is *</label><input id="description" name="description" required /></div>
          <div className="field"><label htmlFor="origin">Where it comes from *</label><input id="origin" name="origin" required aria-describedby="origin-help" /><small id="origin-help">For example the laboratory and report number, or the measuring device.</small></div>
          {files.length > 0 && <details><summary>It replaces another file</summary>
            <div className="field"><label htmlFor="replacesFileId">Replaces</label><select id="replacesFileId" name="replacesFileId"><option value="">None</option>{files.map((f) => <option key={f.id} value={f.id}>{f.key} {f.name}</option>)}</select></div>
            <div className="field"><label htmlFor="replacementReason">Reason</label><input id="replacementReason" name="replacementReason" /></div></details>}
        </ActionForm>
      </section>
    </>
  );
}
