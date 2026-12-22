import { heading, INSTRUCTIONS, sheets, type Column, type Sheet, type SheetName } from './template.ts';
import { columnLetters, type Cell, type Merge, type Problem, type SheetContent } from './workbook.ts';

export type Conversion = 'choice' | 'number to text' | 'date' | 'spaces removed';
/** One filled cell: what the file holds and what it becomes. */
export type Field = { key: string; title: string; cell: string; written: string; value: string; conversion: Conversion | null };
/** One filled row. Choices hold their code, everything else the text as written; empty cells are ''. */
export type Row = { sheet: SheetName; row: number; values: Record<string, string>; fields: Field[] };

/** Checks everything that can be checked without the database. */
export function readRows(workbook: Map<string, SheetContent>): { rows: Row[]; problems: Problem[] } {
  const rows: Row[] = [], problems: Problem[] = [], known = new Set<string>([INSTRUCTIONS, ...sheets.map((s) => s.name)]);
  for (const [name, { data }] of workbook) if (!known.has(name) && data.some((r) => r.some(filled))) problems.push({ sheet: name, row: null, message: 'this sheet is not part of the template; move its records or delete it' });
  for (const sheet of sheets) {
    const content = workbook.get(sheet.name);
    if (!content) { problems.push({ sheet: sheet.name, row: null, message: 'this sheet is missing; use the current template' }); continue; }
    const { data, merges } = content, { index, problem } = findHeadings(sheet, data);
    if (problem) { problems.push({ sheet: sheet.name, row: index + 1, message: problem }); continue; }
    problems.push(...data.slice(0, index).flatMap((r, i) => (r.filter(filled).length > 1 ? [{ sheet: sheet.name, row: i + 1, message: 'only a title may stand above the headings' }] : [])),
      ...merges.flatMap((m) => mergeProblem(m, index + 1, sheet.columns.length)).map(({ row, message }) => ({ sheet: sheet.name, row, message })));
    data.forEach((cells, i) => {
      if (i <= index || !cells.some(filled)) return;
      const at = (message: string) => problems.push({ sheet: sheet.name, row: i + 1, message }), fields: Field[] = [], values: Record<string, string> = {};
      if (cells.slice(sheet.columns.length).some(filled)) at('there is text to the right of the last column');
      sheet.columns.forEach((c, n) => {
        const cell = cells[n] ?? null, result = filled(cell) ? convert(c, cell) : c.required ? { problem: 'this is required' } : null;
        values[c.key] = result && 'value' in result ? result.value : '';
        if (result && 'problem' in result) at(`${c.title}: ${result.problem}`);
        else if (result) fields.push({ key: c.key, title: c.title, cell: `${columnLetters(n + 1)}${i + 1}`, written: asWritten(cell), ...result });
      });
      rows.push({ sheet: sheet.name, row: i + 1, values, fields });
    });
  }
  problems.push(...duplicates(rows), ...rows.flatMap(missingReason));
  if (rows.length === 0 && problems.length === 0) problems.push({ sheet: 'All sheets', row: null, message: 'the file has no records' });
  return { rows, problems };
}
const filled = (c: Cell | undefined) => c !== null && c !== undefined && (typeof c !== 'string' || c.trim() !== '');
const asWritten = (c: Cell) => (c instanceof Date ? c.toISOString().replace('T00:00:00.000Z', '') : String(c));

/** The headings may follow a few title rows. Their order and text must match the template exactly. */
function findHeadings(sheet: Sheet, data: Cell[][]): { index: number; problem?: string } {
  const expected = sheet.columns.map(heading), at = (i: number) => expected.map((_, n) => String(data[i]?.[n] ?? '').trim()), matches = (i: number) => at(i).filter((h, n) => h === expected[n]).length;
  const index = Array.from({ length: Math.min(10, data.length) }, (_, i) => i).reduce((best, i) => (matches(i) > matches(best) ? i : best), 0), wrong = at(index).findIndex((h, n) => h !== expected[n]);
  if (wrong >= 0) return { index, problem: `column ${wrong + 1} must be "${expected[wrong]}"; use the current template` };
  return data[index]!.slice(expected.length).some(filled) ? { index, problem: 'there are extra columns; delete them' } : { index };
}
/** Merged cells are harmless in a title, but not across headings or among the records. Their value is never copied to other rows. */
function mergeProblem(m: Merge, headingRow: number, columns: number): { row: number; message: string }[] {
  if (m.bottom > headingRow) return [{ row: Math.max(m.top, headingRow + 1), message: `the cells ${m.area} are merged; unmerge them and fill in every row` }];
  return m.bottom === headingRow && m.right > m.left && m.left <= columns ? [{ row: headingRow, message: `the headings ${m.area} are merged, so their columns are unclear; unmerge them` }] : [];
}

/** Checks a filled cell against its field and says how its value changes, if it does. */
export function convert(c: Column, cell: Cell): { value: string; conversion: Conversion | null } | { problem: string } {
  if (typeof cell === 'boolean') return { problem: 'this cell holds TRUE or FALSE; format it as text and enter it again' };
  if (cell instanceof Date) {
    if (c.kind !== 'date') return { problem: `this cell is formatted as a date, but the field takes ${c.kind === 'decimal' ? 'a number' : c.kind === 'original' ? 'a number or text' : 'text'}; correct its format and enter it again` };
    return Number.isNaN(cell.getTime()) || cell.getTime() % 86_400_000 !== 0 ? { problem: 'this is not a date without a time' } : { value: cell.toISOString().slice(0, 10), conversion: 'date' };
  }
  const written = String(cell).trim(), short = written.slice(0, 40);
  // Excel stores a copied error value as plain text.
  if (/^#(REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NULL!|NUM!|SPILL!|CALC!|FIELD!|BLOCKED!|CONNECT!|BUSY!|UNKNOWN!|GETTING_DATA)$/i.test(written)) return { problem: `${written} is an Excel error; correct it` };
  if (c.kind === 'original') return String(cell).length > 5000 ? { problem: 'this is too long' } : { value: String(cell), conversion: null }; // Not even spaces are removed.
  if (c.kind === 'date') {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(written) ? new Date(`${written}T00:00:00Z`) : null;
    if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== written) return { problem: `"${short}" is not a date such as 2026-03-31` };
  }
  // A revision such as 1.10 stored as a number has already lost its last digit.
  if (typeof cell === 'number' && c.kind !== 'decimal' && !Number.isInteger(cell)) return { problem: `${written} is stored as a number and may have lost digits; format the cell as text and enter it again` };
  if (written.length > (c.key === 'oldNumber' ? 100 : 5000)) return { problem: 'this is too long' };
  if (c.kind === 'decimal' && !/^-?\d{1,12}(\.\d{1,9})?$/.test(written)) return { problem: `"${short}" is not a number such as 25.5` };
  if (c.kind === 'choice') {
    const chosen = c.options.find(([title]) => title.toLowerCase() === written.toLowerCase());
    return chosen ? { value: chosen[1], conversion: 'choice' } : { problem: `"${short}" is not one of: ${c.options.map(([title]) => title).join(', ')}` };
  }
  return { value: written, conversion: typeof cell === 'number' && c.kind !== 'decimal' ? 'number to text' : written !== String(cell) ? 'spaces removed' : null };
}

/** Numbers in a reference cell. */
export const numbersIn = (written: string) => written.split(/[;\n]/).map((n) => n.trim()).filter(Boolean);
export const columnsOf = (name: SheetName): Column[] => sheets.find((s: Sheet) => s.name === name)!.columns;

function duplicates(rows: Row[]): Problem[] {
  const first = new Map<string, Row>(), problems: Problem[] = [];
  for (const r of rows) {
    // Line numbers may start again in each FMEA. Nothing refers to them.
    const number = r.values.oldNumber!, key = JSON.stringify([r.sheet, r.values.fmea ?? '', number]), other = first.get(key);
    if (!number) continue;
    if (other) problems.push({ sheet: r.sheet, row: r.row, message: `${number} is already used in row ${other.row}` });
    else first.set(key, r);
  }
  return problems;
}
function missingReason(r: Row): Problem[] {
  const linked = columnsOf(r.sheet).some((c) => c.kind === 'refs' && c.many && r.values[c.key]);
  return linked && !r.values.linkReason ? [{ sheet: r.sheet, row: r.row, message: 'Reason for the links: this is required, because the row has links' }] : [];
}
