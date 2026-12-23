import Link from 'next/link';
import { ImportForm } from '../../../components/import-form.tsx';
import { get } from '../../../lib/api.ts';
import { time } from '../../../lib/kinds.ts';
import type { Import, Listed, Me, Person } from '../../../lib/types.ts';

export default async function Imports() {
  const [imports, products, people, me] = await Promise.all([get<Import[]>('imports'), get<Listed[]>('products'), get<Person[]>('users'), get<Me>('me')]);
  const colleagues = people.filter((p) => p.active && p.id !== me.id);
  return (
    <>
      <h1>Import from Excel</h1>
      <section>
        <h2>1. Fill in the template</h2>
        <p>The template covers parts, user needs, design inputs and outputs, hazards, risk controls and FMEA lines. Its first sheet explains every column.</p>
        <p>Enter the product, the Risk Plan and the FMEAs on screen first.</p>
        <p><a className="button" href="/files/imports/template" download>Download template</a></p>
      </section>
      <section>
        <h2>2. Preview and import the file</h2>
        <p className="soft">The preview shows what will happen before anything is stored. Then every row becomes a draft with a new number. If any row has an error, nothing is imported. The file is kept unchanged, so remove personal and patient data first. {me.malwareScanning ? 'It is checked for malware before it is read.' : 'Malware scanning is off, so be sure where the file comes from.'}</p>
        {products.length === 0 ? <p>Enter a <Link href="/records/products/new">product</Link> first.</p> : (
          <ImportForm>
            <div className="field"><label htmlFor="file">Excel file, up to 10 MB *</label><input id="file" name="file" type="file" accept=".xlsx" required /></div>
            <div className="field"><label htmlFor="productItemId">Product *</label><select id="productItemId" name="productItemId" required>{products.length > 1 && <option value="">Choose…</option>}{products.map((p) => <option key={p.item.id} value={p.item.id}>{p.item.key} {String((p.open ?? p.released)!.content.name)}</option>)}</select></div>
            {colleagues.length > 0 && (
              <fieldset><legend>Who else is an author?</legend>
                <small>Tick everyone who prepared this file or wrote the originals. Authors cannot give an independent approval.</small>
                <div className="choices">{colleagues.map((p) => <label key={p.id}><input type="checkbox" name="authorIds" value={p.id} /> {p.name}</label>)}</div>
              </fieldset>
            )}
          </ImportForm>
        )}
      </section>
      <section className="scroll">
        <h2>Earlier imports</h2>
        {imports.length === 0 ? <p className="soft">None yet.</p> : (
          <table><thead><tr><th>Number</th><th>File</th><th>Imported by</th><th>Time</th><th>Status</th></tr></thead>
            <tbody>{imports.map((i) => <tr key={i.id}><td><Link href={`/imports/${i.id}`}>{i.key}</Link></td><td>{i.fileName}{i.unchecked && <><br /><small><strong>Not checked for malware</strong></small></>}</td><td>{people.find((p) => p.id === i.importedBy)?.name}</td><td>{time(i.importedAt)}</td><td>{i.undoneAt ? 'Undone' : 'Imported'}</td></tr>)}</tbody></table>
        )}
      </section>
    </>
  );
}
