import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { readRows } from '../src/import/rows.ts';
import { sheets, templateFile } from '../src/import/template.ts';
import { readWorkbook } from '../src/import/workbook.ts';
import { holder, importFile, type Rows } from './import-file.ts';

const problems = async (bytes: Uint8Array) => { const w = await readWorkbook(bytes); return [...w.problems, ...(w.problems.some((p) => p.row === null) ? [] : readRows(w.sheets).problems)].map((p) => `${p.sheet} ${p.row}: ${p.message}`); };
const changed = async (change: (r: Required<Rows>) => void) => { const r = holder(); change(r); return problems(await importFile(r)); };
/** Edits the stored XML of the first sheet, "Parts". */
const damaged = async (edit: (xml: string) => string) => { const files = unzipSync(await importFile(holder())), path = 'xl/worksheets/sheet1.xml'; files[path] = strToU8(edit(strFromU8(files[path]!))); return zipSync(files); };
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
    expect((await changed((r) => Object.assign(r['Parts'][0]!, { documentRevision: new Date(), name: true, place: 1.1 }))).join('\n')).toMatch(/Name: Excel turned this into TRUE[\s\S]*Source revision: Excel turned this into a date[\s\S]*Place in the source: 1.1 is stored as a number/);
  });
  test('line numbers may start again in another FMEA, but not in the same one', async () => {
    expect(await changed((r) => r['FMEA lines'].push({ ...r['FMEA lines'][0]!, fmea: 'Process' }))).toEqual([]);
    expect(await changed((r) => r['FMEA lines'].push(r['FMEA lines'][0]!))).toEqual(['FMEA lines 3: 1 is already used in row 2']);
  });
  test('what the reader would silently drop: formulas, error values and merged cells', async () => {
    expect(await problems(await cell('<c r="B3"><f>A1</f></c><c r="C3" t="e"><v>#REF!</v></c>'))).toEqual(expect.arrayContaining(['Parts 3: cell B3 has a formula; paste its value instead', 'Parts 3: cell C3 shows an error; correct it']));
    expect(await problems(await damaged((x) => x.replace('</sheetData>', '</sheetData><mergeCells count="1"><mergeCell ref="B2:B5"/></mergeCells>')))).toEqual(['Parts 2: the cells B2:B5 are merged; unmerge them and fill in every row']);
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
