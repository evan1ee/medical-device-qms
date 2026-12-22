import { isEmpty, type List, type Paragraph } from './text.ts';

/** Identifiers stay the same in later revisions, so a document can take over a new revision without losing its texts. */
export type TemplateBlock =
  | { id: string; type: 'heading'; text: string; level: 1 | 2 }
  | { id: string; type: 'fixed'; content: (Paragraph | List)[] }
  | { id: string; type: 'text'; label: string; help: string; required: boolean }
  /** A table filled from controlled records. `table` names one of the tables the system offers. */
  | { id: string; type: 'table'; table: string };
export type Place = Extract<TemplateBlock, { type: 'text' }>;
export type Template = { name: string; purpose: string; blocks: TemplateBlock[] };

export const tablesOf = (t: Template) => t.blocks.filter((b) => b.type === 'table');
export const placesOf = (t: Template): Place[] => t.blocks.filter((b) => b.type === 'text');

export function templateProblems(t: Template): string[] {
  const problems: string[] = [], labels = placesOf(t).map((p) => p.label.trim().toLowerCase());
  if (!t.name.trim()) problems.push('the name is missing');
  if (t.blocks.length === 0) problems.push('it has no content');
  t.blocks.forEach((b, i) => {
    const where = `part ${i + 1}`;
    if (b.type === 'heading' && !b.text.trim()) problems.push(`${where}: the heading is empty`);
    if (b.type === 'fixed' && isEmpty(b.content)) problems.push(`${where}: the fixed wording is empty`);
    if (b.type === 'text' && !b.label.trim()) problems.push(`${where}: the place for text has no name`);
    if (b.type === 'heading' && b.level === 2 && !t.blocks.slice(0, i).some((x) => x.type === 'heading' && x.level === 1)) problems.push(`${where}: a subheading needs a heading before it`);
  });
  const tables = tablesOf(t).map((b) => b.table);
  if (new Set(tables).size !== tables.length) problems.push('it contains the same table twice');
  for (const label of new Set(labels.filter((l, i) => l && labels.indexOf(l) !== i))) problems.push(`two places for text are called "${label}"`);
  return problems;
}
