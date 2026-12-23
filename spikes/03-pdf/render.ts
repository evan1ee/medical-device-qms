// Spike 3: template with linked tables -> frozen PDF, plus a separate signature page.
import { createRequire } from 'node:module';
import { sha256 } from '../lib/hash.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Column = { title: string; field: string; width: string };
export type Block =
  | { type: 'heading' | 'paragraph'; text: string }
  | { type: 'linkedTable'; source: string; columns: Column[] };
export type Template = { id: string; revision: string; landscape?: boolean; blocks: Block[] };
export type Data = Record<string, Record<string, string>[]>;
export type Doc = { id: string; title: string; revision: string; template: Template; data: Data };

function block(b: Block, data: Data) {
  if (b.type === 'heading') return `<h2>${esc(b.text)}</h2>`;
  if (b.type === 'paragraph') return `<p>${esc(b.text)}</p>`;
  const rows = data[b.source];
  if (!rows) throw new Error(`no data for linked table: ${b.source}`);
  const cell = (r: Record<string, string>, c: Column) => {
    if (r[c.field] === undefined) throw new Error(`missing value: ${b.source}.${c.field}`);
    return `<td>${esc(r[c.field])}</td>`;
  };
  return `<table><colgroup>${b.columns.map((c) => `<col style="width:${c.width}">`).join('')}</colgroup>
    <thead><tr>${b.columns.map((c) => `<th>${esc(c.title)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${b.columns.map((c) => cell(r, c)).join('')}</tr>`).join('')}</tbody></table>`;
}

const css = `body{font:10pt "DejaVu Sans",sans-serif;margin:0} h1{font-size:16pt} h2{font-size:12pt;break-after:avoid}
  table{border-collapse:collapse;width:100%;table-layout:fixed} th,td{border:1px solid #555;padding:4px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
  th{background:#e6e9ee} thead{display:table-header-group} tr{break-inside:avoid}`;

async function pdf(title: string, footer: string, body: string, landscape = false): Promise<Buffer> {
  const browser = await chromium.launch();
  try {
    // No scripts and no network: document content must not be able to do anything.
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
    const page = await context.newPage();
    await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${body}</body></html>`);
    const small = 'font:8px DejaVu Sans,sans-serif;width:100%;padding:0 15mm;display:flex;justify-content:space-between';
    return await page.pdf({ format: 'A4', landscape, printBackground: true, tagged: true, outline: true, displayHeaderFooter: true,
      margin: { top: '20mm', bottom: '20mm', left: '15mm', right: '15mm' },
      headerTemplate: `<div style="${small}"><span>${esc(title)}</span></div>`,
      footerTemplate: `<div style="${small}"><span>${esc(footer)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>` });
  } finally { await browser.close(); }
}

export const renderDocument = async (d: Doc) => pdf(`${d.id} ${d.title}`, `${d.id} rev ${d.revision} · template ${d.template.id} rev ${d.template.revision}`,
  `<h1>${esc(d.title)}</h1>${d.template.blocks.map((b) => block(b, d.data)).join('')}`, d.template.landscape);

export const renderSignaturePage = (d: Doc, signedPdf: Uint8Array, signatures: { name: string; meaning: string; time: string }[]) =>
  pdf(`${d.id} signature page`, `${d.id} rev ${d.revision}`,
    `<h1>Signature page</h1><p>${esc(d.id)} revision ${esc(d.revision)}</p><p>SHA-256 of signed PDF: ${sha256(signedPdf)}</p>` +
    block({ type: 'linkedTable', source: 's', columns: [{ title: 'Name', field: 'name', width: '40%' }, { title: 'Meaning', field: 'meaning', width: '25%' }, { title: 'Time (UTC)', field: 'time', width: '35%' }] }, { s: signatures }));
