import { strFromU8, unzipSync, zipSync } from 'fflate';
import readExcelFile from 'read-excel-file/node';

export type Problem = { sheet: string; row: number | null; message: string };
/** Rows and columns count from 1. */
export type Merge = { area: string; top: number; bottom: number; left: number; right: number };
export type SheetContent = { data: Cell[][]; merges: Merge[] };
export type Cell = string | number | boolean | Date | null;
/** The file itself cannot be read, so there is nothing to list by row. */
export class UnreadableFile extends Error {}

const maxUnpackedBytes = 50 * 1024 * 1024, maxRow = 5000, maxColumn = 100;
const unreadable = 'this is not a readable .xlsx file; save it as an Excel workbook and try again';

/** Reads an untrusted Excel file. Anything that would silently lose or change a value is reported instead. */
export async function readWorkbook(bytes: Uint8Array): Promise<{ sheets: Map<string, SheetContent>; problems: Problem[] }> {
  let files: Record<string, Uint8Array>, unpacked = 0;
  try {
    files = unzipSync(bytes, { filter: (f) => { if ((unpacked += f.originalSize) > maxUnpackedBytes) throw new UnreadableFile('this file is too large when unpacked'); return true; } });
  } catch (e) { throw e instanceof UnreadableFile ? e : new UnreadableFile(unreadable); }
  // The reader needs minutes for large markup with unclosed tags, so it never sees any.
  for (const [path, content] of Object.entries(files)) if (/\.(xml|rels)$/i.test(path) && /<[^<>]*(?:<|$)/.test(strFromU8(content))) throw new UnreadableFile(unreadable);
  const problems: Problem[] = [], merges = new Map<string, Merge[]>();
  for (const [name, path] of sheetFiles(files)) { const found = inspect(name, strFromU8(files[path]!)); problems.push(...found.problems); merges.set(name, found.merges); }
  if (problems.some((p) => p.row === null)) return { sheets: new Map(), problems };
  try {
    // Packed again from what was just measured, because a file can lie about its unpacked size.
    const sheets = await readExcelFile(Buffer.from(zipSync(files, { level: 0 })), { trim: false });
    return { sheets: new Map(sheets.map((s) => [s.sheet, { data: s.data as Cell[][], merges: merges.get(s.sheet) ?? [] }])), problems };
  } catch { throw new UnreadableFile(unreadable); }
}

const attribute = (tag: string, name: string) => new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1];
const tags = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(\\s[^<>]*)>`, 'g'))].map((m) => m[1]!);
function sheetFiles(files: Record<string, Uint8Array>): [name: string, path: string][] {
  const workbook = files['xl/workbook.xml'], relations = files['xl/_rels/workbook.xml.rels'];
  if (!workbook || !relations) throw new UnreadableFile(unreadable);
  const targets = new Map(tags(strFromU8(relations), 'Relationship').map((t) => [attribute(t, 'Id'), attribute(t, 'Target')]));
  return tags(strFromU8(workbook), 'sheet').map((t) => {
    const target = targets.get(/\s\w+:id\s*=\s*["']([^"']*)["']/.exec(t)?.[1]), path = target?.startsWith('/') ? target.slice(1) : `xl/${target}`;
    if (!files[path]) throw new UnreadableFile(unreadable);
    return [(attribute(t, 'name') ?? '').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'), path];
  });
}

const columnNumber = (letters: string) => [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0);
export const columnLetters = (n: number): string => (n > 26 ? columnLetters(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

/** Finds what the reader would drop without a word: formulas, error values, merged cells and cells far outside the table. */
function inspect(sheet: string, xml: string): { problems: Problem[]; merges: Merge[] } {
  const problems: Problem[] = [], merges: Merge[] = [], stop = (message: string) => ({ problems: [{ sheet, row: null, message }], merges: [] });
  let cell = '', row = 0;
  for (const [, closing, tag, attributes] of xml.matchAll(/<(\/?)(?:\w+:)?(c|f|mergeCell)(\s[^<>]*|\/)?>/g)) {
    if (closing) continue;
    if (tag === 'mergeCell') {
      const area = attribute(attributes ?? '', 'ref') ?? '';
      const [, left, top, right, bottom] = /^([A-Z]{1,3})(\d{1,7}):([A-Z]{1,3})(\d{1,7})$/.exec(area) ?? [];
      if (!left || !right) return stop('the sheet cannot be read; save it again with Excel');
      merges.push({ area, top: Number(top), bottom: Number(bottom), left: columnNumber(left), right: columnNumber(right) });
    } else if (tag === 'f') problems.push({ sheet, row, message: `cell ${cell} has a formula; paste its value instead` });
    else {
      cell = attribute(attributes ?? '', 'r') ?? '';
      const [, letters, digits] = /^([A-Z]{1,3})(\d{1,7})$/.exec(cell) ?? [];
      if (!letters || !digits) return stop('the sheet cannot be read; save it again with Excel');
      row = Number(digits);
      if (row > maxRow || columnNumber(letters) > maxColumn) return stop(`cell ${cell} is far outside the table; delete the unused rows and columns, or copy the records into a new template`);
      if (attribute(attributes ?? '', 't') === 'e') problems.push({ sheet, row, message: `cell ${cell} shows an error; correct it` });
    }
  }
  return { problems, merges };
}
