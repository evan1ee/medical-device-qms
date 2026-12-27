import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { Badge } from '../../../components/content.tsx';
import { get } from '../../../lib/api.ts';
import { time } from '../../../lib/kinds.ts';
import type { EvidenceFile, FileBlock, FileBlocks, Me, Person } from '../../../lib/types.ts';
import { liftBlock, uploadFile } from '../../actions.ts';

export default async function Evidence() {
  const [files, { blocks, lastCheck, overdue }, people, me] = await Promise.all([get<EvidenceFile[]>('evidence-files'), get<FileBlocks>('file-blocks'), get<Person[]>('users'), get<Me>('me')]);
  const active = blocks.filter((b) => !b.lifted), lifted = blocks.filter((b) => b.lifted), blocked = (id: string) => active.some((b) => b.file.id === id);
  const file = (b: FileBlock) => (b.file.kind === 'import' ? <Link href={`/imports/${b.file.id}`}>{b.file.key} {b.file.name}</Link> : <>{b.file.key} {b.file.name}</>);
  const replacement = (f: EvidenceFile) => files.find((x) => x.replacesFileId === f.id);
  return (
    <>
      <h1>Stored files</h1>
      <p className="soft">Every uploaded file: evidence, pictures, drawings, CAD files and files from outside.</p>
      {!me.malwareScanning && <p role="note"><strong>Malware scanning is off on this installation.</strong> New files are stored without a check and marked until one is made.</p>}
      <section className="scroll">
        {files.length === 0 ? <p className="soft">No files yet.</p> : (
          <table><thead><tr><th>Number</th><th>File</th><th>What it is</th><th>Where it comes from</th><th>Uploaded</th></tr></thead>
            <tbody>{files.map((f) => <tr key={f.id} id={`file-${f.id}`}><td>{f.key}</td><td>{blocked(f.id) ? <>{f.name} <strong>Blocked</strong></> : <a href={`/files/${f.id}`} download>{f.name}</a>}{f.unchecked && <><br /><small><strong>Not checked for malware</strong></small></>}{replacement(f) && <><br /><small>Replaced by {replacement(f)!.key}: {replacement(f)!.replacementReason}</small></>}</td><td>{f.description}{f.kind === 'cad' && <><br /><small>CAD file</small></>}</td><td>{f.origin}</td><td>{time(f.uploadedAt)}</td></tr>)}</tbody></table>
        )}
      </section>
      {active.map((b) => (
        <section key={b.id} id={b === active[0] ? 'blocked' : undefined}>
          <h2>{file(b)} is blocked</h2>
          <p>Malware was found on {time(b.foundAt)}: {b.finding}. The file is unchanged but cannot be downloaded, and nothing that relies on it can be approved.</p>
          <h3>What uses it</h3>
          {b.usedBy.length === 0 ? <p className="soft">Nothing at the moment.</p> : <ul>{b.usedBy.map((u) => <li key={`${u.id}${u.label}`}><Link href={u.kind === 'item' ? `/items/${u.id}` : `/quality-records/${u.id}`}>{u.key}</Link> {u.kind === 'item' && 'revision '}{u.label} <Badge code={u.status} /></li>)}</ul>}
          <details><summary>Lift the block</summary>
            <p className="soft">Only a Quality approver can do this, after IT has checked the file. IT finds it in the file storage under the name {b.file.id}. The block returns if something different is found.</p>
            <ActionForm action={liftBlock} submit="Lift the block" hidden={{ blockId: b.id }}><div className="field"><label htmlFor={`lift-${b.id}`}>Reason *</label><input id={`lift-${b.id}`} name="reason" required aria-describedby={`lift-help-${b.id}`} /><small id={`lift-help-${b.id}`}>Name the check by IT: who, when and what they found.</small></div></ActionForm></details>
        </section>
      ))}
      <section id={active.length ? undefined : 'blocked'}>
        <h2>Nightly file check</h2>
        <p className={overdue ? 'error' : 'soft'}>{lastCheck ? `Last run ${time(lastCheck.checkedAt)}: ${lastCheck.clean} of ${lastCheck.files} files ${lastCheck.scanned ? 'clean' : 'unchanged. They were not checked for malware, because scanning was off'}.` : 'It has not run yet.'}{overdue && ' It should run every night. Tell IT.'}</p>
        {lastCheck && lastCheck.problems.length > 0 && <><p>Problems:</p><ul>{lastCheck.problems.map((p) => <li key={p}>{p}</li>)}</ul></>}
        {lifted.length > 0 && <details><summary>Lifted blocks</summary><ul>{lifted.map((b) => <li key={b.id}>{file(b)}: {b.finding}. Lifted by {people.find((p) => p.id === b.lifted!.by)?.name}, {time(b.lifted!.at)}: {b.lifted!.reason}</li>)}</ul></details>}
      </section>
      <section>
        <h2>Upload a file</h2>
        <p className="soft">The original is kept unchanged and cannot be deleted. Remove personal and patient data first. {me.malwareScanning ? 'Every file is checked for malware. Files with a password or with macros are refused.' : 'The file is not checked for malware, so be sure where it comes from.'}</p>
        <ActionForm action={uploadFile} submit="Upload">
          <div className="field"><label htmlFor="file">File *</label><input id="file" name="file" type="file" required /></div>
          <div className="field"><label htmlFor="kind">Kind of file</label><select id="kind" name="kind"><option value="other">PDF, picture, report or other, up to 25 MB</option><option value="cad">CAD file, up to 100 MB</option></select></div>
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
