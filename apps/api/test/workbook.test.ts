import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { convert, readRows } from '../src/import/rows.ts';
import { sheets, templateFile, type Column } from '../src/import/template.ts';
import { readWorkbook } from '../src/import/workbook.ts';
import { holder, importFile, type Rows } from './import-file.ts';

const problems = async (bytes: Uint8Array) => { const w = await readWorkbook(bytes); return [...w.problems, ...(w.problems.some((p) => p.row === null) ? [] : readRows(w.sheets).problems)].map((p) => `${p.sheet} ${p.row}: ${p.message}`); };
const changed = async (change: (r: Required<Rows>) => void) => { const r = holder(); change(r); return problems(await importFile(r)); };
/** Edits the stored XML of the first sheet, "Parts". */
const damaged = async (edit: (xml: string) => string, titleRows = 0) => { const files = unzipSync(await importFile(holder(), titleRows)), path = 'xl/worksheets/sheet1.xml'; files[path] = strToU8(edit(strFromU8(files[path]!))); return zipSync(files); };
const cell = (xml: string) => damaged((x) => x.replace('</row></sheetData>', `${xml}</row></sheetData>`));

test('the empty template can be read back and has no records', async () => {
  const w = await readWorkbook(await templateFile());
  expect([...w.sheets.keys()]).toEqual(['Instructions', ...sheets.map((s) => s.name)]);
  expect(await problems(await templateFile())).toEqual(['All sheets null: the file has no records']);
});
test('a filled template keeps every value and its row', async () => {
  const w = await readWorkbook(await importFile(holder())), { rows, problems } = readRows(w.sheets);
  expect(problems).toEqual([]);
  expect(rows.find((r) => r.sheet === 'Design inputs')).toMatchObject({ row: 2, values: { oldNumber: 'REQ-7', lowerLimit: '25.1', upperLimit: '', userNeeds: 'UN 1', documentRevision: 'C' } });
  expect(rows.find((r) => r.sheet === 'Risk controls')!.values.type).toBe('design');
});

describe('every error is listed with its sheet and row', () => {
  test('missing, unknown and unreadable values', async () => {
    expect(await changed((r) => {
      r['Hazards'].push({ oldNumber: 'H2', name: 'Other', applicability: 'Maybe', document: '' }, { oldNumber: 'H1', name: 'Again', applicability: 'No' });
      r['Design inputs'][0]!.lowerLimit = '25,1';
      r['Design outputs'][0]!.linkReason = '';
    })).toEqual([
      expect.stringMatching(/^Hazards 3: Applies to this product: "Maybe" is not one of: Yes, No/), 'Hazards 3: Source document: this is required',
      expect.stringMatching(/^Design inputs 2: Lower limit: "25,1" is not a number/), 'Hazards 4: H1 is already used in row 2', expect.stringMatching(/^Design outputs 2: Reason for the links: this is required/),
    ]);
  });
  test('values that Excel changed', async () => {
    expect((await changed((r) => Object.assign(r['Parts'][0]!, { name: true, place: 1.1 }))).join('\n')).toMatch(/Name: this cell holds TRUE or FALSE[\s\S]*Place in the source: 1.1 is stored as a number/);
  });
  test('date cells in text, identifier and numeric risk fields', async () => {
    const day = new Date('2026-03-01');
    expect(await changed((r) => { Object.assign(r['Parts'][0]!, { oldNumber: day, name: day, documentRevision: day }); Object.assign(r['FMEA lines'][0]!, { oldSeverity: day, oldRPN: day }); r['Design inputs'][0]!.lowerLimit = day; })).toEqual([
      ...['Part number', 'Name', 'Source revision'].map((c) => `Parts 2: ${c}: this cell is formatted as a date, but the field takes text; correct its format and enter it again`),
      'Design inputs 2: Lower limit: this cell is formatted as a date, but the field takes a number; correct its format and enter it again',
      ...['FMEA lines 2: Old severity', 'FMEA lines 2: Old RPN'].map((c) => `${c}: this cell is formatted as a date, but the field takes a number or text; correct its format and enter it again`),
    ]);
  });
  test('RSK-9: old ratings are kept exactly, as text or number', async () => {
    const rows = holder();
    Object.assign(rows['FMEA lines'][0]!, { oldSeverity: ' High (S3) ', oldOccurrence: 3, oldDetection: 'low\nor none', oldRPN: 'n/a' });
    const read = readRows((await readWorkbook(await importFile(rows))).sheets);
    expect(read.problems).toEqual([]);
    expect(read.rows.at(-1)!.values).toMatchObject({ oldSeverity: ' High (S3) ', oldOccurrence: '3', oldDetection: 'low\nor none', oldRPN: 'n/a' });
    expect(await changed((r) => { r['FMEA lines'][0]!.oldSeverity = '#REF!'; })).toEqual(['FMEA lines 2: Old severity: #REF! is an Excel error; correct it']);
  });
  test('line numbers may start again in another FMEA, but not in the same one', async () => {
    expect(await changed((r) => r['FMEA lines'].push({ ...r['FMEA lines'][0]!, fmea: 'Process' }))).toEqual([]);
    expect(await changed((r) => r['FMEA lines'].push(r['FMEA lines'][0]!))).toEqual(['FMEA lines 3: 1 is already used in row 2']);
  });
  test('formulas and error values, also without a stored value or copied as text', async () => {
    expect(await problems(await cell('<c r="B3"><f>A1</f></c><c r="C3" t="e"><v>#REF!</v></c>'))).toEqual(expect.arrayContaining(['Parts 3: cell B3 has a formula; paste its value instead', 'Parts 3: cell C3 shows an error; correct it']));
    expect(await problems(await cell('<c r="B3"><f>A1</f><v>7</v></c><c r="C3"><f t="shared" si="0"/><v>7</v></c>'))).toEqual(expect.arrayContaining([expect.stringMatching(/cell B3 has a formula/), expect.stringMatching(/cell C3 has a formula/)]));
    expect(await changed((r) => { r['Parts'][0]!.name = '#N/A'; })).toEqual(['Parts 2: Name: #N/A is an Excel error; correct it']);
  });
  test('merged cells among the records or across headings, but not in a title', async () => {
    const merged = (area: string, titleRows = 0) => damaged((x) => x.replace('</sheetData>', `</sheetData><mergeCells count="1"><mergeCell ref="${area}"/></mergeCells>`), titleRows).then(problems);
    expect(await merged('B2:B5')).toEqual(['Parts 2: the cells B2:B5 are merged; unmerge them and fill in every row']);
    expect(await merged('A1:A2')).toEqual(['Parts 2: the cells A1:A2 are merged; unmerge them and fill in every row']); // Reaches into the records.
    expect(await merged('A1:B1')).toEqual(['Parts 1: the headings A1:B1 are merged, so their columns are unclear; unmerge them']);
    for (const [area, titleRows] of [['A1:E1', 1], ['A1:E2', 2], ['A2:C2', 2], ['F1:H1', 0]] as const) expect(await merged(area, titleRows)).toEqual([]);
  });
  test('a title may stand above the headings, a record may not', async () => {
    expect(await problems(await importFile(holder(), 2))).toEqual([]);
    expect(await problems(await damaged((x) => x.replace(/(<c r="A1"[\s\S]*?<\/c>)/, '$1<c r="B1"><v>5</v></c>'), 1))).toEqual(['Parts 1: only a title may stand above the headings']);
  });
  test('a changed template', async () => {
    expect(await problems(await damaged((x) => x.replace(/<c r="A1"[\s\S]*?<\/c>/, '')))).toEqual([expect.stringMatching(/^Parts 1: column 1 must be "Part number \*"/)]);
    const files = unzipSync(await importFile(holder()));
    files['xl/workbook.xml'] = strToU8(strFromU8(files['xl/workbook.xml']!).replace('name="Parts"', 'name="Parts &amp; more"'));
    expect(await problems(zipSync(files))).toEqual(['Parts & more null: this sheet is not part of the template; move its records or delete it', 'Parts null: this sheet is missing; use the current template']);
  });
});

describe('untrusted files', () => {
  test('files that are not workbooks are refused', async () => {
    for (const bytes of [new Uint8Array(), strToU8('hello'), zipSync({ 'a.txt': strToU8('x') })]) await expect(readWorkbook(bytes)).rejects.toThrow('not a readable .xlsx file');
  });
  test('a file that unpacks to far more than its size is refused, also if it lies about that', async () => {
    await expect(readWorkbook(zipSync({ a: new Uint8Array(60 * 1024 * 1024) }))).rejects.toThrow('too large');
    const files = unzipSync(await importFile(holder())), bytes = Buffer.from(zipSync({ ...files, 'xl/worksheets/sheet1.xml': new Uint8Array(60 * 1024 * 1024).fill(32) }));
    for (let i = bytes.indexOf('PK\x01\x02', 0, 'latin1'); i >= 0; i = bytes.indexOf('PK\x01\x02', i + 1, 'latin1')) if (bytes.readUInt32LE(i + 24) > 50e6) bytes.writeUInt32LE(100, i + 24);
    expect((await readWorkbook(bytes).then((w) => readRows(w.sheets).problems.length, () => 1))).toBeGreaterThan(0);
  });
  test('a cell far outside the table does not use up the memory', async () => {
    for (const r of ['A1048576', 'XFD2']) expect(await problems(await cell(`<c r="${r}"><v>1</v></c>`))).toEqual([expect.stringMatching(new RegExp(`^Parts null: cell ${r} is far outside the table`))]);
  });
  test('damaged markup is handled quickly', async () => {
    const start = Date.now();
    await problems(await damaged(() => `<worksheet><sheetData>${'<c '.repeat(2_000_000)}`)).catch(() => {});
    expect(Date.now() - start).toBeLessThan(5000);
  });
});

describe('cell types follow the field', () => {
  const field = (kind: 'text' | 'decimal' | 'date'): Column => ({ key: 'x', title: 'X', help: '', kind });
  test('a date field takes a date, and nothing else', () => {
    // The template has no date field yet. The rule is ready for the first one.
    expect(convert(field('date'), new Date('2026-03-01'))).toEqual({ value: '2026-03-01', conversion: 'date' });
    expect(convert(field('date'), '2026-03-01')).toEqual({ value: '2026-03-01', conversion: null });
    for (const cell of [new Date('2026-03-01T13:30:00Z'), '2026-02-30', '1 March', 46082, true]) expect(convert(field('date'), cell)).toHaveProperty('problem');
  });
  test('every change to a value is reported', () => {
    expect(convert(field('text'), ' x ')).toEqual({ value: 'x', conversion: 'spaces removed' });
    expect(convert(field('text'), 7)).toEqual({ value: '7', conversion: 'number to text' });
    expect(convert(field('decimal'), 25.1)).toEqual({ value: '25.1', conversion: null });
  });
});
