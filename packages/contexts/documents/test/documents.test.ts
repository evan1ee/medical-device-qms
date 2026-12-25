import { crc32 } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { samplePng } from '@qms/testing';
import { changesBetween, documentPage, documentProblems, isEmpty, outline, parseText, readPicture, signaturePage, templateProblems, TextError, withoutPrivateDetails, writeText, type Document, type Template, type TextBlock } from '../src/index.ts';

const p = (text: string): TextBlock & { type: 'paragraph' } => ({ type: 'paragraph', runs: [{ text, bold: false, italic: false }] });
const template: Template = { name: 'Report', purpose: '', blocks: [
  { id: 'h1', type: 'heading', level: 1, text: 'Scope' }, { id: 'f', type: 'fixed', content: [p('This report follows the Risk Plan.')] }, { id: 'scope', type: 'text', label: 'Scope', help: '', required: true },
  { id: 'h2', type: 'heading', level: 2, text: 'Limits' }, { id: 'limits', type: 'text', label: 'Limits', help: '', required: false }, { id: 'h3', type: 'heading', level: 1, text: 'Result' }] };
const doc = (texts: Document['texts']): Document => ({ productItemId: 'p', templateRevisionId: 't', title: 'Report of the holder', existingNumber: '', texts });

describe('templates', () => {
  test('a complete template has no problems', () => expect(templateProblems(template)).toEqual([]));
  test.each<[string, Partial<Template>, RegExp]>([
    ['no name', { name: ' ' }, /name is missing/], ['nothing in it', { blocks: [] }, /no content/],
    ['an empty heading', { blocks: [{ id: 'a', type: 'heading', level: 1, text: '' }] }, /part 1: the heading is empty/],
    ['a subheading without a heading', { blocks: [{ id: 'a', type: 'heading', level: 2, text: 'x' }] }, /needs a heading before/],
    ['empty fixed wording', { blocks: [{ id: 'a', type: 'fixed', content: [p(' ')] }] }, /fixed wording is empty/],
    ['two places with one name', { blocks: ['a', 'b'].map((id) => ({ id, type: 'text' as const, label: id === 'a' ? 'Scope' : ' scope', help: '', required: false })) }, /two places for text are called "scope"/],
  ])('%s is reported', (_, over, message) => expect(templateProblems({ ...template, ...over }).join()).toMatch(message));
});

describe('a document fills the places of its template', () => {
  test('headings are numbered and required texts are missed', () => {
    const { parts } = outline(doc([]), template);
    expect(parts.map((x) => (x.type === 'heading' ? `${x.number} ${x.text}` : x.type))).toEqual(['1 Scope', 'text', 'missing', '1.1 Limits', '2 Result']);
    expect(documentProblems(doc([]), template)).toEqual(['the text "Scope" is missing']);
    expect(documentProblems(doc([{ blockId: 'scope', label: 'Scope', content: [p('All parts')] }]), template)).toEqual([]);
  });
  test('DOC-1: a text without a place is kept, named and blocks release', () => {
    const lost = { blockId: 'old', label: 'History', content: [p('Important')] }, d = doc([{ blockId: 'scope', label: 'Scope', content: [p('x')] }, lost]);
    expect(outline(d, template).leftover).toEqual([lost]);
    expect(documentProblems(d, template)).toEqual(['the text "History" has no place in the template; move or delete it']);
  });
  test('a picture needs a caption, and alone it is not an empty text', () => {
    const picture: TextBlock = { type: 'picture', fileId: 'x', caption: ' ' };
    expect(isEmpty([picture])).toBe(false); expect(isEmpty([p(' ')])).toBe(true);
    expect(documentProblems(doc([{ blockId: 'scope', label: 'Scope', content: [picture] }]), template)).toEqual(['a picture in "Scope" has no caption']);
  });
});

describe('DOC-2: only complete PNG and JPG pictures are accepted', () => {
  const png = samplePng(40, 30);
  // The smallest structure of a JPG: start, size, picture data with a stuffed byte and a restart mark, end.
  const jpg = Buffer.from('ffd8 ffe00004aabb ffc0000b08001e002801011100 ffda0003ff 12ff00 34ffd0 56 ffd9'.replaceAll(' ', ''), 'hex');
  test('type and size are read from the content', () => {
    expect(readPicture(png)).toEqual({ type: 'image/png', width: 40, height: 30 });
    expect(readPicture(jpg)).toEqual({ type: 'image/jpeg', width: 40, height: 30 });
    expect(readPicture(Buffer.concat([jpg, Buffer.from('camera data')]))).not.toBeNull();
  });
  test('every cut-off file is refused, wherever it ends', () => {
    for (const file of [png, jpg]) for (let n = 0; n < file.length; n++) expect(readPicture(file.subarray(0, n)), `${n} bytes`).toBeNull();
  });
  test('a changed byte in a PNG is noticed', () => {
    for (let n = 8; n < png.length; n++) { const bad = Buffer.from(png); bad[n]! ^= 1; expect(readPicture(bad), `byte ${n}`).toBeNull(); }
  });
  test('other files are refused', () => { for (const s of ['', 'text', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'GIF89a', '%PDF-1.7']) expect(readPicture(Buffer.from(s))).toBeNull(); });
});

describe('tables and layout', () => {
  const withTable: Template = { ...template, blocks: [...template.blocks, { id: 'tab', type: 'table', table: 'risk.hazards' }] };
  test('a table stands at its place in the template, and the same table twice is reported', () => {
    const shown = { name: 'Hazards', wide: false, columns: [{ title: 'Number', width: 100 }], rows: [['HZ-001']] };
    expect(outline(doc([]), withTable, { tab: shown }).parts.at(-1)).toEqual({ type: 'table', ...shown });
    expect(templateProblems({ ...withTable, blocks: [...withTable.blocks, { id: 'again', type: 'table', table: 'risk.hazards' }] })).toEqual(['it contains the same table twice']);
  });
  test('hostile text stays text everywhere on the page', () => {
    const bad = `<img src=x onerror="a">'&`, run = { text: bad, bold: true, italic: true };
    const page = documentPage({ key: 'DOC-001', revision: 'A', title: bad, existingNumber: bad, template: bad, package: 1, test: false, shown: { product: bad, tables: {}, names: { 'DI-001': bad }, history: [{ revision: 'A', package: 1, title: bad, changeRequest: bad, released: '' }] },
      outline: { parts: [{ type: 'heading', level: 1, number: '1', text: bad }, { type: 'text', content: [{ type: 'paragraph', runs: [run, { record: 'DI-001' }] }, { type: 'list', numbered: true, items: [[run]] }, { type: 'picture', fileId: 'f', caption: bad }] }, { type: 'missing', label: bad }, { type: 'table', name: bad, wide: true, columns: [{ title: bad, width: 100 }], rows: [[bad]] }] } }, new Map([['f', 'data:image/png;base64,AA']]));
    for (const html of [page.body, page.header, page.footer]) { expect(html).not.toContain('<img src=x'); expect(html).not.toContain(`'&`); }
  });
  test('CHG-14: every page of a PDF from a test installation says so', () => {
    const doc = (test: boolean, number: number | null) => documentPage({ key: 'D', revision: 'A', title: 'T', existingNumber: '', template: '', package: number, test, shown: { product: '', tables: {}, names: {}, history: [] }, outline: { parts: [] } }, new Map()).header;
    const signed = (test: boolean) => signaturePage({ number: 1, title: 'T', test, changeRequest: '', releasedAt: '', manifestHash: '', signatures: [], entries: [] }).header;
    for (const page of [doc(true, 1), doc(true, null), signed(true)]) expect(page).toContain('TEST, not an official record');
    for (const page of [doc(false, 1), doc(false, null), signed(false)]) expect(page).not.toContain('TEST');
  });
  test('a missing picture stops the PDF instead of leaving a gap', () => {
    expect(() => documentPage({ key: 'D', revision: 'A', title: '', existingNumber: '', template: '', package: null, test: false, shown: { product: '', tables: {}, names: {}, history: [] }, outline: { parts: [{ type: 'text', content: [{ type: 'picture', fileId: 'f', caption: '' }] }] } }, new Map())).toThrow(/picture is missing/);
  });
});

describe('private details of a photo are left out of the PDF copy', () => {
  const secret = 'GPS 48.1371 N', tiff = (turned: number) => Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, turned, 0, 0, 0, 0, 0, 0, 0]), Buffer.from(secret)]);
  const jpg = (turned: number) => {
    const exif = Buffer.concat([Buffer.from('Exif\0\0'), tiff(turned)]), comment = Buffer.from(secret);
    return Buffer.concat([Buffer.from('ffd8ffe1', 'hex'), Buffer.from([0, exif.length + 2]), exif, Buffer.from([0xff, 0xfe, 0, comment.length + 2]), comment, Buffer.from('ffc0000b08001e002801011100ffda0003ff12ff0034ffd056ffd9', 'hex'), comment]);
  };
  test('JPG: only the rotation is kept', () => {
    const [plain, turned] = [1, 6].map((r) => Buffer.from(withoutPrivateDetails(jpg(r))));
    expect(plain!.toString('hex')).toBe('ffd8ffc0000b08001e002801011100ffda0003ff12ff0034ffd056ffd9');
    expect(turned!.includes(secret)).toBe(false); expect(turned!.length).toBe(plain!.length + 36); expect(readPicture(turned!)).toEqual(readPicture(jpg(6)));
    expect(Buffer.from(withoutPrivateDetails(turned!))).toEqual(turned);
  });
  test('PNG: added texts go, and the picture stays complete', () => {
    const png = samplePng(4, 3), body = Buffer.concat([Buffer.from('tEXt'), Buffer.from(secret)]), part = Buffer.alloc(body.length + 8);
    part.writeUInt32BE(secret.length, 0); body.copy(part, 4); part.writeUInt32BE(crc32(body), body.length + 4);
    expect(Buffer.from(withoutPrivateDetails(Buffer.concat([png.subarray(0, 33), part, png.subarray(33), Buffer.from(secret)])))).toEqual(png);
  });
});

describe('DOC-5: only a change of the shown data makes a document outdated', () => {
  const table = (rows: string[][], titles = ['Number', 'Name', 'Rule']) => ({ product: 'P', names: {}, tables: { t: { name: 'Hazards', wide: false, columns: titles.map((title) => ({ title, width: 10 })), rows } } });
  const a = ['HZ-001\nrevision A', 'Heat', 'x'], b = ['HZ-002\nrevision A', 'Noise', 'y'];
  test('added, removed and changed records are told apart, whatever their order', () => {
    expect(changesBetween(table([a, b]), table([b, a]))).toEqual([]);
    expect(changesBetween(table([a]), table([b, ['HZ-001\nrevision B', 'Heat', 'z']]))).toEqual([
      { place: 'Hazards', record: 'HZ-001', kind: 'changed', details: [{ name: 'Number', before: a[0], after: 'HZ-001\nrevision B' }, { name: 'Rule', before: 'x', after: 'z' }] },
      { place: 'Hazards', record: 'HZ-002', kind: 'added', details: [] }]);
    expect(changesBetween(table([a, b]), table([b])).map((c) => [c.record, c.kind])).toEqual([['HZ-001', 'removed']]);
  });
  test('a record with several rows names the row, and its new revision only once', () => {
    const plan = (revision: string, ...rules: string[]) => table(rules.map((r, i) => [`RP-001\nrevision ${revision}`, `Severity ${i + 1}`, r]));
    expect(changesBetween(plan('A', '1', '2'), plan('B', '1', '3', '4'))[0]!.details.map((d) => [d.name, d.after])).toEqual([['Number', 'RP-001\nrevision B'], ['Severity 2: Rule', '3'], ['Number', 'RP-001\nrevision B'], ['Name', 'Severity 3'], ['Severity 3: Rule', '4']]);
  });
  test('redesigned columns are no change, but a new revision still is', () => {
    expect(changesBetween(table([a]), table([['HZ-001\nrevision A', 'Other text']], ['Number', 'Text']))).toEqual([]);
    expect(changesBetween(table([a]), table([['HZ-001\nrevision B', 'Other text']], ['Number', 'Text']))).toHaveLength(1);
  });
  test('the product and records named in the text count', () => {
    const state = (product: string, names: Record<string, string>) => ({ product, tables: {}, names });
    expect(changesBetween(state('P', { 'DI-001': 'revision A' }), state('Q', {})).map((c) => c.details[0]!.after)).toEqual(['Q', 'no longer in force']);
  });
});

describe('plain-text markup parsing and writing', () => {
  const files = [{ id: 'f1', key: 'EF-003' }];
  test('round-trips paragraphs, styles, escaping, lists, record refs and pictures', () => {
    const source = [
      'Plain **bold** *italic* ***both*** and [DI-001].',
      'Escaped \\*not italic\\* and \\[not a link].',
      '\\- looks like a bullet',
      '1\\) looks like a number',
      '- first item',
      '- second *item*',
      '',
      '- separate bullet list',
      '1. numbered one',
      '2. numbered two',
      '[picture EF-003: Front view]',
    ].join('\n');
    const blocks = parseText(source, files);
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'paragraph', 'paragraph', 'paragraph', 'list', 'list', 'list', 'picture']);
    expect(blocks[0]).toEqual({
      type: 'paragraph',
      runs: [
        { text: 'Plain ', bold: false, italic: false },
        { text: 'bold', bold: true, italic: false },
        { text: ' ', bold: false, italic: false },
        { text: 'italic', bold: false, italic: true },
        { text: ' ', bold: false, italic: false },
        { text: 'both', bold: true, italic: true },
        { text: ' and ', bold: false, italic: false },
        { record: 'DI-001' },
        { text: '.', bold: false, italic: false },
      ],
    });
    expect(blocks[7]).toEqual({ type: 'picture', fileId: 'f1', caption: 'Front view' });
    const written = writeText(blocks, files);
    expect(parseText(written, files)).toEqual(blocks);
  });

  test('throws TextError for unknown picture keys', () => {
    expect(() => parseText('[picture EF-999: Missing]', files)).toThrow(TextError);
    expect(() => parseText('[picture EF-999: Missing]', files)).toThrow(/EF-999/);
  });
});
