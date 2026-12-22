// Trial for Step 3: pictures, very long tables and mixed page orientation in one PDF.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = join(import.meta.dirname, '../out');
const run = (tool: string, ...args: string[]) => execFileSync(tool, args, { maxBuffer: 1e8 }).toString();
const pagesOf = (file: string) => run('pdftotext', '-layout', file, '-').split('\f').slice(0, -1);
const sizesOf = (file: string, pages: number) => [...run('pdfinfo', '-f', '1', '-l', String(pages), file).matchAll(/Page +\d+ size: +([\d.]+) x ([\d.]+)/g)].map((m) => (Number(m[1]) > Number(m[2]) ? 'landscape' : 'portrait'));
let browser: any;
before(async () => { mkdirSync(out, { recursive: true }); browser = await chromium.launch(); });
after(() => browser.close());

/** A picture made by the browser itself, so no binary file is needed here. */
async function picture(width: number, height: number, type: 'png' | 'jpeg', noise = false): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent('<body style="margin:0"><canvas></canvas>');
  await page.evaluate(([w, h, n]: [number, number, boolean]) => {
    const c = document.querySelector('canvas')!, x = c.getContext('2d')!; c.width = w; c.height = h; c.style.display = 'block';
    x.fillStyle = '#c22'; x.fillRect(0, 0, w / 2, h); x.fillStyle = '#22c'; x.fillRect(w / 2, 0, w / 2, h);
    if (n) for (let i = 0; i < 60_000; i++) { x.fillStyle = `hsl(${Math.random() * 360} 60% 50%)`; x.fillRect(Math.random() * w, Math.random() * h, 40, 40); }
  }, [width, height, noise]);
  const bytes = await page.screenshot({ type, ...(type === 'jpeg' ? { quality: 90 } : {}) });
  await page.close();
  return bytes;
}
/** Adds what a phone camera adds: a rotation mark and private details. */
function withPhoneData(jpeg: Buffer, rotation: number): Buffer {
  const secret = Buffer.from('PRIVATE-GPS-48.1371,11.5754\0'), ifd = Buffer.alloc(2 + 2 * 12 + 4);
  ifd.writeUInt16BE(2, 0);
  ifd.writeUInt16BE(0x010e, 2); ifd.writeUInt16BE(2, 4); ifd.writeUInt32BE(secret.length, 6); ifd.writeUInt32BE(8 + ifd.length, 10);
  ifd.writeUInt16BE(0x0112, 14); ifd.writeUInt16BE(3, 16); ifd.writeUInt32BE(1, 18); ifd.writeUInt16BE(rotation, 22);
  const body = Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08', 'latin1'), ifd, secret]), head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}
const css = `@page{size:A4;margin:20mm 15mm} @page wide{size:A4 landscape} .wide{page:wide}
  body{font:10pt "DejaVu Sans",sans-serif;margin:0} h2{break-after:avoid} table{border-collapse:collapse;width:100%;table-layout:fixed}
  th,td{border:1px solid #555;padding:4px;text-align:left;vertical-align:top;overflow-wrap:anywhere} tr{break-inside:avoid} thead{display:table-header-group}
  figure{margin:0 0 5mm;break-inside:avoid} img{display:block;max-width:100%;max-height:150mm}`;
const img = (bytes: Buffer, caption: string, type = 'jpeg') => `<figure><img alt="${caption}" src="data:image/${type};base64,${bytes.toString('base64')}"><figcaption>${caption}</figcaption></figure>`;
const table = (name: string, rows: number, columns: number, cell = 'Some text that needs two lines in a narrow column') => `<table><thead><tr>${Array.from({ length: columns }, (_, c) => `<th>${name} column ${c + 1}</th>`).join('')}</tr></thead><tbody>${Array.from({ length: rows }, (_, r) => `<tr><td>${name}-${String(r + 1).padStart(4, '0')}</td>${`<td>${cell}</td>`.repeat(columns - 1)}</tr>`).join('')}</tbody></table>`;
async function pdf(name: string, body: string, check = true): Promise<{ file: string; bytes: Buffer; broken: string[] }> {
  const context = await browser.newContext({ javaScriptEnabled: false, offline: true }), page = await context.newPage();
  await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Trial</title><style>${css}</style><body>${body}</body></html>`, { waitUntil: 'load' });
  const broken = check ? await page.locator('img').evaluateAll((all: HTMLImageElement[]) => all.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.alt)) : [];
  const small = 'font:8px DejaVu Sans;width:100%;padding:0 15mm';
  const bytes = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true, displayHeaderFooter: true, headerTemplate: `<div style="${small}">DOC-009 Trial</div>`, footerTemplate: `<div style="${small}">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>` });
  await context.close();
  const file = join(out, `${name}.pdf`);
  writeFileSync(file, bytes);
  return { file, bytes, broken };
}

test('a wide table gets landscape pages inside a portrait document, with header, footer and page numbers everywhere', async () => {
  const { file } = await pdf('mixed', `<h2>Start</h2><p>Text</p><div class="wide"><h2>FMEA</h2>${table('FL', 60, 9)}</div><h2>End</h2><p>Text after the table</p>`);
  const pages = pagesOf(file), sizes = sizesOf(file, pages.length);
  assert.equal(sizes[0], 'portrait'); assert.equal(sizes.at(-1), 'portrait'); assert.ok(sizes.slice(1, -1).every((s) => s === 'landscape') && sizes.length > 3, sizes.join());
  pages.forEach((p, i) => { assert.match(p, /DOC-009 Trial/); assert.match(p, new RegExp(`Page ${i + 1} of ${pages.length}`)); });
  pages.slice(1, -1).forEach((p) => assert.match(p, /FL column/));
});

test('a table of 2000 rows is complete, each row once', async () => {
  const start = Date.now(), { file, bytes } = await pdf('long', table('LR', 2000, 6)), text = pagesOf(file).join('\n');
  for (let r = 1; r <= 2000; r++) assert.equal(text.split(`LR-${String(r).padStart(4, '0')}`).length, 2, `row ${r}`);
  console.log(`2000 rows: ${pagesOf(file).length} pages, ${Date.now() - start} ms, ${Math.round(bytes.length / 1024)} KB`);
});

test('a row taller than a page continues on the next page without losing text', async () => {
  const { file } = await pdf('tall', table('TR', 1, 2, Array.from({ length: 900 }, (_, i) => `word${i}.`).join(' '))), text = pagesOf(file).join(' ');
  assert.ok(pagesOf(file).length > 1);
  for (let i = 0; i < 900; i++) assert.ok(text.includes(`word${i}.`), `word${i}`);
});

test('pictures keep their proportions, stay with their caption and are embedded', async () => {
  const [png, jpeg] = [await picture(800, 400, 'png'), await picture(600, 1200, 'jpeg')];
  const { file, broken } = await pdf('pictures', `${img(png, 'Figure 1', 'png')}${img(jpeg, 'Figure 2')}${table('PR', 30, 4)}${img(png, 'Figure 3', 'png')}`);
  assert.deepEqual(broken, []);
  const list = run('pdfimages', '-list', file).split('\n').slice(2).filter((l) => / image /.test(l)).map((l) => l.trim().split(/ +/));
  assert.ok(list.some((l) => l[3] === '800' && l[4] === '400') && list.some((l) => l[3] === '600' && l[4] === '1200'), JSON.stringify(list));
  const pages = pagesOf(file), pictureOn = (n: number) => pages.findIndex((p) => p.includes(`Figure ${n}`)) + 1;
  for (const n of [1, 2, 3]) assert.ok(list.some((l) => Number(l[0]) === pictureOn(n)), `figure ${n} is on the page of its caption`);
});

test('FINDING: a damaged picture leaves a silent gap; neither the size nor the decoder of the browser finds every case', async () => {
  const png = await picture(400, 300, 'png', true), jpeg = await picture(400, 300, 'jpeg', true), found: Record<string, unknown> = {};
  const cases: [string, Buffer, string][] = [['good png', png, 'png'], ['good jpeg', jpeg, 'jpeg'], ['png header only', png.subarray(0, 60), 'png'], ['half png', png.subarray(0, png.length / 2), 'png'], ['half jpeg', jpeg.subarray(0, jpeg.length / 2), 'jpeg'], ['text', Buffer.from('not a picture'), 'png']];
  for (const [name, bytes, type] of cases) {
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true }), page = await context.newPage();
    await page.setContent(img(bytes, name, type), { waitUntil: 'load' });
    found[name] = await page.locator('img').evaluate((i: HTMLImageElement) => i.decode().then(() => [i.naturalWidth > 0, 'decoded'], () => [i.naturalWidth > 0, 'refused']));
    await context.close();
  }
  assert.deepEqual(found['text'], [false, 'refused']);
  for (const name of ['png header only', 'half png', 'half jpeg']) assert.deepEqual(found[name], [true, 'decoded'], name); // So the program must read the file itself.
});

test('FINDING: private details of a photo reach the PDF unless the browser has to turn the photo', async () => {
  const plain = await picture(600, 300, 'jpeg');
  for (const rotation of [1, 6]) {
    const { bytes } = await pdf(`phone${rotation}`, img(withPhoneData(plain, rotation), 'Phone photo'));
    assert.equal(bytes.includes('PRIVATE-GPS'), rotation === 1);
  }
});

test('many large photos', async () => {
  const photo = await picture(4000, 3000, 'jpeg', true), start = Date.now(), { bytes, broken } = await pdf('photos', Array.from({ length: 20 }, (_, i) => img(Buffer.concat([photo, Buffer.from([i])]), `Photo ${i + 1}`)).join(''));
  assert.deepEqual(broken, []);
  console.log(`20 photos of 12 megapixels, ${(photo.length / 1e6).toFixed(1)} MB each: ${Date.now() - start} ms, PDF ${(bytes.length / 1e6).toFixed(1)} MB`);
});
