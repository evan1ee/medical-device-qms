import Link from 'next/link';
import { ActionForm } from '../../../../components/action-form.tsx';
import { Badge, Reason } from '../../../../components/content.tsx';
import { get } from '../../../../lib/api.ts';
import { kindByType, time } from '../../../../lib/kinds.ts';
import type { FileBlocks, ImportView, Person } from '../../../../lib/types.ts';
import { undoImport } from '../../../actions.ts';
import { Crumbs } from '../../../../components/page.tsx';

export default async function ImportPage({ params }: { params: Promise<{ id: string }> }) {
  const [i, people, { blocks }] = await Promise.all([get<ImportView>(`imports/${(await params).id}`), get<Person[]>('users'), get<FileBlocks>('file-blocks')]);
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? 'Unknown';
  return (
    <>
      <Crumbs trail={[['/imports', 'Import']]} />
      <h1>{i.key} {i.fileName}</h1>
      <section>
        <dl>
          <div><dt>Imported by</dt><dd>{name(i.importedBy)}, {time(i.importedAt)}</dd></div>
          <div><dt>Other authors</dt><dd>{i.authorIds.map(name).join(', ') || 'None named'}</dd></div>
          <div><dt>Original file</dt><dd>{blocks.some((b) => b.file.id === i.id && !b.lifted) ? <>Blocked, because malware was found in it. See <Link href="/evidence#blocked">Evidence files</Link>.</> : <a href={`/files/imports/${i.id}`} download>Download</a>}{i.unchecked && <strong> Not checked for malware</strong>}</dd></div>
          {i.undoneAt && <div><dt>Undone by</dt><dd>{name(i.undoneBy!)}, {time(i.undoneAt)}: {i.undoReason}</dd></div>}
        </dl>
      </section>
      {!i.undoneAt && <section><h2>Next step</h2><p>Finish the drafts and rate the FMEA lines. Then add all drafts of this import to a <Link href="/packages">package</Link> in one step.</p>
        <details><summary>Undo this import</summary><p className="soft">Discards all its drafts, so you can correct the file and import it again. This works until a draft is changed, used by another record or added to a package.</p>
          <ActionForm action={undoImport} submit="Undo import" danger hidden={{ importId: i.id }}><Reason id="undo-reason" /></ActionForm></details></section>}
      <section className="scroll">
        <h2>Records ({i.records.length})</h2>
        <table><thead><tr><th>Number</th><th>Old number</th><th>Kind</th><th>Source</th><th>Row</th><th>Status</th></tr></thead>
          <tbody>{i.records.map((r) => <tr key={r.itemId}><td><Link href={`/items/${r.itemId}`}>{r.key}</Link></td><td>{r.source.oldNumber}</td><td>{kindByType(r.type)?.one}</td><td>{r.source.document}, revision {r.source.documentRevision}, {r.source.place}</td><td>{r.source.row}</td><td><Badge code={r.status} />{r.source.changed && ' Changed'}</td></tr>)}</tbody></table>
      </section>
    </>
  );
}
