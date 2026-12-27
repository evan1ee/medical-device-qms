import type { Outline } from './document.ts';
import type { ShownData } from './shown.ts';
import type { Run, TextBlock } from './text.ts';

/** The one layout of all documents. It writes HTML that is printed as a PDF; nothing in it can run or load anything. */
export const escaped = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export type Page = { title: string; body: string; header: string; footer: string };
export type PrintedDocument = { key: string; revision: string; title: string; existingNumber: string; template: string; /** Empty until the company is released as a setting. */ company?: string; /** Null for a draft. */ package: number | null; /** Made on a test installation (CHG-14). */ test: boolean; outline: Pick<Outline, 'parts'>; shown: ShownData };

export const lines = (text: string) => escaped(text).replaceAll('\n', '<br>');
export const table = (head: { title: string; width: number }[], rows: string[][]) => `<table><thead><tr>${head.map((c) => `<th style="width:${Number(c.width)}%">${escaped(c.title)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${lines(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
export const details = (rows: [string, string][]) => `<dl>${rows.map(([name, value]) => `<div><dt>${escaped(name)}</dt><dd>${lines(value)}</dd></div>`).join('')}</dl>`;
/** Chinese comes from the server's font, because it is too large to carry in every PDF. The image for an installation holds Noto Sans CJK. */
const family = "Document,'Noto Sans CJK SC','WenQuanYi Zen Hei',sans-serif";
export const small = (parts: string) => `<div style="font:7.5pt ${family};width:100%;margin:0 15mm;display:flex;justify-content:space-between;gap:6mm;color:#333">${parts}</div>`;
export const cut = (text: string) => `<span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${escaped(text)}</span>`;
export const testMark = '<b style="color:#b00020;font-size:10pt;white-space:nowrap">TEST, not an official record</b>';
export const pageNumber = '<span style="white-space:nowrap">Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>';

function textOf(blocks: TextBlock[], names: ShownData['names'], pictures: Map<string, string>): string {
  const run = (r: Run) => {
    if ('record' in r) return `${escaped(r.record)}${names[r.record] ? ` (${escaped(names[r.record]!)})` : ''}`;
    const text = r.italic ? `<em>${escaped(r.text)}</em>` : escaped(r.text);
    return r.bold ? `<strong>${text}</strong>` : text;
  };
  const runs = (all: Run[]) => all.map(run).join('');
  return blocks.map((b) => {
    if (b.type === 'paragraph') return `<p>${runs(b.runs)}</p>`;
    if (b.type === 'list') { const tag = b.numbered ? 'ol' : 'ul'; return `<${tag}>${b.items.map((i) => `<li>${runs(i)}</li>`).join('')}</${tag}>`; }
    const source = pictures.get(b.fileId);
    if (!source) throw new Error('a picture is missing'); // Never print a silent gap.
    return `<figure><img alt="${escaped(b.caption)}" src="${source}"><figcaption>${escaped(b.caption)}</figcaption></figure>`;
  }).join('');
}

/** `pictures` holds the address of each picture's data. */
export function documentPage(d: PrintedDocument, pictures: Map<string, string>): Page {
  const parts = d.outline.parts.map((p) => {
    if (p.type === 'heading') return `<h${p.level + 1}>${p.number} ${escaped(p.text)}</h${p.level + 1}>`;
    if (p.type === 'text') return textOf(p.content, d.shown.names, pictures);
    if (p.type === 'missing') return `<p class="missing">Not written yet: ${escaped(p.label)}</p>`;
    return p.rows.length ? `<div${p.wide ? ' class="wide"' : ''}><h4>${escaped(p.name)}</h4>${table(p.columns, p.rows)}</div>` : `<h4>${escaped(p.name)}</h4><p>No records.</p>`;
  });
  const history = d.shown.history.map((h) => [h.revision, String(h.package), h.title, h.changeRequest, h.released || 'See signature page']);
  return {
    title: `${d.key}, revision ${d.revision}: ${d.title}`,
    header: small(`<span style="white-space:nowrap"><b>${escaped(d.key)}, revision ${escaped(d.revision)}</b></span>${cut(d.title)}${d.package === null ? '<b style="color:#b00020;font-size:10pt;white-space:nowrap">DRAFT, not released</b>' : d.test ? '' : '<span></span>'}${d.test ? testMark : ''}`),
    footer: small(`${cut(d.template)}<span style="white-space:nowrap">Printed copies are not controlled</span>${pageNumber}`),
    body: `<h1>${escaped(d.title)}</h1>${details([...(d.company ? [['Company', d.company] as [string, string]] : []), ['Document number', d.key], ['Revision', d.revision], ...(d.existingNumber ? [['Existing number', d.existingNumber] as [string, string]] : []), ['Product', d.shown.product], ['Template', d.template],
      ['Approval', d.package === null ? 'Draft. Not approved and not released.' : `Package ${d.package}. Its signature page shows the signatures and the release date.`]])}${parts.join('')}
      ${history.length ? `<h4>Revision history</h4>${table([{ title: 'Revision', width: 12 }, { title: 'Package', width: 12 }, { title: 'Title of the package', width: 38 }, { title: 'Change Request', width: 18 }, { title: 'Released', width: 20 }], history)}` : ''}`,
  };
}

export type SignedPackage = {
  company?: string;
  number: number; title: string; test: boolean; changeRequest: string; releasedAt: string; manifestHash: string;
  signatures: { name: string; actingFor: string; meaning: string; time: string }[];
  entries: { action: string; key: string; revision: string; contentHash: string; pdf: string }[];
};
export function signaturePage(p: SignedPackage): Page {
  return {
    title: `Signature page of package ${p.number}`,
    header: small(`<b>Signature page</b>${cut(`Package ${p.number}: ${p.title}`)}${p.test ? testMark : '<span></span>'}`),
    footer: small(`<span>Times are UTC</span><span style="white-space:nowrap">Printed copies are not controlled</span>${pageNumber}`),
    body: `<h1>Signature page</h1>${details([...(p.company ? [['Company', p.company] as [string, string]] : []), ['Package', `${p.number}: ${p.title}`], ['Change Request', p.changeRequest || 'None'], ['Released', p.releasedAt], ['Content hash', p.manifestHash]])}
      <h4>Signatures</h4>${table([{ title: 'Name', width: 26 }, { title: 'Acting for', width: 22 }, { title: 'Meaning', width: 28 }, { title: 'Time', width: 24 }], p.signatures.map((s) => [s.name, s.actingFor, s.meaning, s.time]))}
      <h4>Signed content</h4>${table([{ title: 'Number', width: 14 }, { title: 'Revision', width: 11 }, { title: 'Action', width: 13 }, { title: 'Hashes (SHA-256)', width: 62 }], p.entries.map((e) => [e.key, e.revision, e.action, `Content: ${e.contentHash}${e.pdf ? `\nPDF: ${e.pdf}` : ''}`]))}`,
  };
}

export const styles = `@page{size:A4;margin:24mm 15mm 20mm} @page wide{size:A4 landscape} .wide{page:wide}
  body{font:9.5pt/1.4 ${family};margin:0 .4mm;color:#111} h1{font-size:16pt;margin:0 0 5mm} h2{font-size:13pt;margin:7mm 0 2mm} h3{font-size:11pt;margin:5mm 0 2mm} h4{font-size:9.5pt;margin:4mm 0 1.5mm}
  h1,h2,h3,h4{break-after:avoid;line-height:1.25} p,ul,ol{margin:0 0 2.5mm} p,li{overflow-wrap:anywhere;orphans:2;widows:2}
  dl{margin:0 0 5mm;border:1px solid #888;padding:2mm 3mm} dl div{display:flex;gap:4mm} dt{flex:0 0 45mm;color:#444} dd{margin:0;overflow-wrap:anywhere}
  table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:8pt;line-height:1.3;margin:0 0 4mm} th,td{border:1px solid #777;padding:1mm 1.5mm;text-align:left;vertical-align:top;overflow-wrap:anywhere} th{background:#eee} tr{break-inside:avoid} thead{display:table-header-group}
  figure{margin:0 0 5mm;break-inside:avoid} img{display:block;max-width:100%;max-height:150mm} figcaption{font-size:8.5pt;margin-top:1mm} .missing{color:#b00020;font-weight:bold}`;
