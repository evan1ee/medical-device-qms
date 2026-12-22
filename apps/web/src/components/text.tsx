import { Fragment, type ReactNode } from 'react';
import { compare, linesOf, type PictureFile, type TextLine } from '../lib/text.ts';
import type { DocumentText, Outline, Run, TemplateBlock, TextBlock } from '../lib/types.ts';

const Runs = ({ runs, newTab }: { runs: Run[]; newTab?: boolean | undefined }) => <>{runs.map((r, i) => {
  if ('record' in r) return <a key={i} href={`/numbers/${r.record}`} {...(newTab ? { target: '_blank' } : {})}>{r.record}</a>;
  const text = r.italic ? <em>{r.text}</em> : r.text;
  return <Fragment key={i}>{r.bold ? <strong>{text}</strong> : text}</Fragment>;
})}</>;

/** Authored text as it reads. `newTab` keeps a form with unsaved text open when a record is followed. */
export function TextView({ blocks, start = 1, newTab }: { blocks: TextBlock[]; start?: number; newTab?: boolean }) {
  return (
    <div className="text">
      {blocks.map((b, i) => {
        if (b.type === 'paragraph') return <p key={i}><Runs runs={b.runs} newTab={newTab} /></p>;
        if (b.type === 'picture') return <figure key={i}><img src={`/pictures/${b.fileId}`} alt={b.caption} loading="lazy" /><figcaption>{b.caption || <em>No caption</em>}</figcaption></figure>;
        const items = b.items.map((runs, n) => <li key={n}><Runs runs={runs} newTab={newTab} /></li>);
        return b.numbered ? <ol key={i} start={start}>{items}</ol> : <ul key={i}>{items}</ul>;
      })}
    </div>
  );
}

function Changes<T>({ before, now, keyOf, show }: { before: T[]; now: T[]; keyOf: (x: T) => string; show: (x: T) => ReactNode }) {
  return <>{compare(before, now, keyOf).map(({ kind, line }, i) => (kind === 'same' ? <div key={i}>{show(line)}</div> : kind === 'removed' ? <del key={i} className="line">{show(line)}</del> : <ins key={i} className="line">{show(line)}</ins>))}</>;
}
/** All texts of a document. With `before`, removed and added lines are marked. */
export function TextChanges({ now, before, files }: { now: DocumentText[]; before?: DocumentText[] | undefined; files: PictureFile[] }) {
  const all = [...now, ...(before ?? []).filter((b) => !now.some((n) => n.blockId === b.blockId)).map((b) => ({ ...b, content: [] }))];
  if (all.length === 0) return <em>nothing written yet</em>;
  return <>{all.map((t) => (
    <div key={t.blockId} className="written"><h4>{t.label}</h4>
      {before ? <Changes before={linesOf(before.find((b) => b.blockId === t.blockId)?.content ?? [], files)} now={linesOf(t.content, files)} keyOf={(l: TextLine) => l.typed} show={(l) => <TextView blocks={[l.block]} start={l.start} />} /> : <TextView blocks={t.content} />}
    </div>
  ))}</>;
}

type TableName = { value: string; text: string };
const partName = { heading: 'Heading', fixed: 'Fixed wording', text: 'Place for text', table: 'Table from records' };
function Part({ part: p, tables }: { part: TemplateBlock; tables: TableName[] }) {
  return (
    <div className="part"><small>{p.type === 'heading' && p.level === 2 ? 'Subheading' : partName[p.type]}</small>
      {p.type === 'heading' ? <strong>{p.text}</strong> : p.type === 'fixed' ? <TextView blocks={p.content} /> : p.type === 'table' ? <span>{tables.find((t) => t.value === p.table)?.text ?? p.table}</span> : <span>{p.label}, {p.required ? 'required' : 'optional'}{p.help && `. ${p.help}`}</span>}
    </div>
  );
}
export function TemplateChanges({ now, before, tables }: { now: TemplateBlock[]; before?: TemplateBlock[] | undefined; tables: TableName[] }) {
  return now.length || before?.length ? <Changes before={before ?? now} now={now} keyOf={(p) => JSON.stringify({ ...p, id: '' })} show={(p) => <Part part={p} tables={tables} />} /> : <em>empty</em>;
}

/** Records shown by the document. They are changed in the records themselves. */
function Shown({ table: { name, columns, rows } }: { table: Extract<Outline['parts'][number], { type: 'table' }> }) {
  return (
    <div className="shown"><strong>{name}</strong>
      {rows.length === 0 ? <p>No records.</p> : <div className="scroll"><table><thead><tr>{columns.map((c) => <th key={c.title}>{c.title}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, n) => <td key={n}>{c}</td>)}</tr>)}</tbody></table></div>}
    </div>
  );
}
/** The whole document in reading order, with the numbers of its headings. */
export function DocumentView({ outline, title }: { outline: Outline; title: string }) {
  return (
    <article className="document">
      <h3>{title}</h3>
      {outline.parts.map((p, i) => (p.type === 'heading' ? (p.level === 1 ? <h4 key={i}>{p.number} {p.text}</h4> : <h5 key={i}>{p.number} {p.text}</h5>) : p.type === 'missing' ? <p key={i} className="error">Not written yet: {p.label}</p> : p.type === 'table' ? <Shown key={i} table={p} /> : <TextView key={i} blocks={p.content} />))}
      {outline.parts.length === 0 && <p className="soft">Nothing written yet.</p>}
    </article>
  );
}
