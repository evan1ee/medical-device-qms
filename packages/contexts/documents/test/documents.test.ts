import { describe, expect, test } from 'vitest';
import { samplePng } from '@qms/testing';
import { documentProblems, isEmpty, outline, readPicture, templateProblems, type Document, type Template, type TextBlock } from '../src/index.ts';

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
