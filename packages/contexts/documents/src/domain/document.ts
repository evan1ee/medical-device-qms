import { placesOf, type Place, type Template } from './template.ts';
import type { ShownTable } from './shown.ts';
import { isEmpty, picturesIn, recordsIn, type TextBlock } from './text.ts';

/** The label is kept with the text, so it can still be named after the template drops its place. */
export type DocumentText = { blockId: string; label: string; content: TextBlock[] };
export type Document = { productItemId: string; templateRevisionId: string; title: string; existingNumber: string; texts: DocumentText[] };

export type Part =
  | { type: 'heading'; level: 1 | 2; number: string; text: string }
  | { type: 'text'; content: TextBlock[] }
  | ({ type: 'table' } & ShownTable)
  /** A required text that nobody has written yet. */
  | { type: 'missing'; label: string };
export type Outline = { parts: Part[]; places: (Place & { content: TextBlock[] })[]; /** Texts whose place the template no longer has. */ leftover: DocumentText[] };

/** The document as it reads: the template filled with the authored texts. Screens and PDF use this one order. */
export function outline(doc: Pick<Document, 'texts'>, template: Template, tables: Record<string, ShownTable> = {}): Outline {
  const textOf = (id: string) => doc.texts.find((t) => t.blockId === id)?.content ?? [], parts: Part[] = [];
  let main = 0, sub = 0;
  for (const b of template.blocks) {
    if (b.type === 'heading') {
      if (b.level === 1) { main++; sub = 0; } else sub++;
      parts.push({ type: 'heading', level: b.level, number: b.level === 1 ? `${main}` : `${main}.${sub}`, text: b.text });
    } else if (b.type === 'fixed') parts.push({ type: 'text', content: b.content });
    else if (b.type === 'table') { const table = tables[b.id]; if (table) parts.push({ type: 'table', ...table }); }
    else if (!isEmpty(textOf(b.id))) parts.push({ type: 'text', content: textOf(b.id) });
    else if (b.required) parts.push({ type: 'missing', label: b.label });
  }
  const places = placesOf(template);
  return { parts, places: places.map((p) => ({ ...p, content: textOf(p.id) })), leftover: doc.texts.filter((t) => !places.some((p) => p.id === t.blockId)) };
}

export function documentProblems(doc: Document, template: Template): string[] {
  const { parts, leftover } = outline(doc, template), problems = doc.title.trim() ? [] : ['the title is missing'];
  for (const p of parts) if (p.type === 'missing') problems.push(`the text "${p.label}" is missing`);
  for (const t of leftover) problems.push(`the text "${t.label}" has no place in the template; move or delete it`);
  for (const t of doc.texts) if (t.content.some((b) => b.type === 'picture' && !b.caption.trim())) problems.push(`a picture in "${t.label}" has no caption`);
  return problems;
}

type WithTexts = { texts: Pick<DocumentText, 'content'>[] };
export const allPictures = (doc: WithTexts): string[] => [...new Set(doc.texts.flatMap((t) => picturesIn(t.content)))];
export const allRecords = (doc: WithTexts): string[] => [...new Set(doc.texts.flatMap((t) => recordsIn(t.content)))];
