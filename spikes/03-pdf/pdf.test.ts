import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { sha256 } from '../lib/hash.ts';
import { doc } from './fixture.ts';
import { renderDocument, renderSignaturePage } from './render.ts';

const out = join(import.meta.dirname, '../out');
const text = (f: string) => execFileSync('pdftotext', ['-layout', join(out, f), '-']).toString();
let first: Buffer, pages: string[];
before(async () => {
  mkdirSync(out, { recursive: true });
  first = await renderDocument(doc);
  writeFileSync(join(out, 'document.pdf'), first);
  pages = text('document.pdf').split('\f').filter((p) => p.trim());
});

test('every linked row appears exactly once', () => {
  const all = pages.join('\n');
  for (const id of [...doc.data.inputs, ...doc.data.fmea].map((r) => r.id)) assert.equal(all.split(id).length - 1, 1, id);
});

test('each page has the document identity, page number and table header', () => {
  assert.ok(pages.length > 5);
  pages.forEach((p, i) => {
    assert.match(p, new RegExp(`Page ${i + 1} of ${pages.length}`));
    assert.match(p, /DOC-7 rev C · template TPL-1 rev A/);
    assert.match(p, /Acceptance criterion|Hazardous situation/);
  });
});

test('symbols and European languages survive', () => {
  for (const s of ['≤ ≥ ± μ Ω °C', 'Prüfung', 'écart', 'żółć', 'Ελληνικά', '≥ 150 N at 23 ± 2 °C']) assert.ok(pages.join('\n').includes(s), s);
});

test('hostile content is printed as text', () => assert.ok(pages.join('\n').includes('<script>')));

test('missing linked data stops rendering instead of leaving a silent blank', async () => {
  await assert.rejects(renderDocument({ ...doc, data: { inputs: doc.data.inputs } }), /no data for linked table/);
  await assert.rejects(renderDocument({ ...doc, data: { ...doc.data, fmea: [{ id: 'FL-001' }] } }), /missing value/);
});

test('FINDING: rendering again gives the same text but a different file hash', async () => {
  await new Promise((r) => setTimeout(r, 1100));
  const again = await renderDocument(doc);
  writeFileSync(join(out, 'again.pdf'), again);
  assert.equal(text('again.pdf'), text('document.pdf'));
  assert.notEqual(sha256(again), sha256(first)); // So the PDF must be stored, never regenerated.
});

test('the signature page names the exact signed PDF', async () => {
  writeFileSync(join(out, 'signatures.pdf'), await renderSignaturePage(doc, first, [{ name: 'Ana Example', meaning: 'approved', time: '2026-12-22 09:00:00' }]));
  const t = text('signatures.pdf');
  assert.ok(t.includes(sha256(first))); assert.match(t, /Ana Example\s+approved/);
});
