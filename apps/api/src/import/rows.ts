import { heading, INSTRUCTIONS, sheets, type Column, type Sheet, type SheetName } from './template.ts';
import type { Cell, Problem } from './workbook.ts';

/** One filled row. Choices hold their code, everything else the text as written; empty cells are ''. */
export type Row = { sheet: SheetName; row: number; values: Record<string, string> };

/** Checks everything that can be checked without the database. */
export function readRows(workbook: Map<string, Cell[][]>): { rows: Row[]; problems: Problem[] } {
  const rows: Row[] = [], problems: Problem[] = [], known = new Set<string>([INSTRUCTIONS, ...sheets.map((s) => s.name)]);
  for (const [name, data] of workbook) if (!known.has(name) && data.some((r) => r.some(filled))) problems.push({ sheet: name, row: null, message: 'this sheet is not part of the template; move its records or delete it' });
  for (const sheet of sheets) {
    const data = workbook.get(sheet.name);
    if (!data) { problems.push({ sheet: sheet.name, row: null, message: 'this sheet is missing; use the current template' }); continue; }
    const expected = sheet.columns.map(heading), found = (data[0] ?? []).map((c) => String(c ?? '')), wrong = expected.findIndex((h, i) => found[i] !== h);
    if (wrong >= 0 || found.slice(expected.length).some(Boolean)) {
      problems.push({ sheet: sheet.name, row: 1, message: wrong >= 0 ? `column ${wrong + 1} must be "${expected[wrong]}"; use the current template` : 'there are extra columns; delete them' });
      continue;
    }
    data.forEach((cells, i) => {
      if (i === 0 || !cells.some(filled)) return;
      const at = (message: string) => problems.push({ sheet: sheet.name, row: i + 1, message });
      if (cells.slice(sheet.columns.length).some(filled)) at('there is text to the right of the last column');
      rows.push({ sheet: sheet.name, row: i + 1, values: Object.fromEntries(sheet.columns.map((c, n) => [c.key, value(c, cells[n] ?? null, at)])) });
    });
  }
  problems.push(...duplicates(rows), ...rows.flatMap(missingReason));
  if (rows.length === 0 && problems.length === 0) problems.push({ sheet: 'All sheets', row: null, message: 'the file has no records' });
  return { rows, problems };
}
const filled = (c: Cell) => c !== null && c !== '';

function value(c: Column, cell: Cell, at: (message: string) => void): string {
  const refuse = (message: string) => { at(`${c.title}: ${message}`); return ''; };
  if (!filled(cell)) return c.required ? refuse('this is required') : '';
  if (cell instanceof Date) return refuse('Excel turned this into a date; format the cell as text and enter it again');
  if (typeof cell === 'boolean') return refuse('Excel turned this into TRUE or FALSE; format the cell as text and enter it again');
  const written = String(cell).trim();
  // A revision such as 1.10 stored as a number has already lost its last digit.
  if (typeof cell === 'number' && c.kind !== 'decimal' && !Number.isInteger(cell)) return refuse(`${written} is stored as a number and may have lost digits; format the cell as text and enter it again`);
  if (written.length > (c.key === 'oldNumber' ? 100 : 5000)) return refuse('this is too long');
  if (c.kind === 'decimal' && !/^-?\d{1,12}(\.\d{1,9})?$/.test(written)) return refuse(`"${written.slice(0, 40)}" is not a number such as 25.5`);
  if (c.kind === 'choice') {
    const chosen = c.options.find(([title]) => title.toLowerCase() === written.toLowerCase());
    return chosen ? chosen[1] : refuse(`"${written.slice(0, 40)}" is not one of: ${c.options.map(([title]) => title).join(', ')}`);
  }
  return written;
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
