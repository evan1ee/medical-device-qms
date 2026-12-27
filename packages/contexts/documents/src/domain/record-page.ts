import { cut, details, escaped, lines, pageNumber, small, table, testMark, type Page } from './layout.ts';

export type RecordPart = { heading: string; intro?: string } & ({ details: [string, string][] } | { columns: { title: string; width: number }[]; rows: string[][]; wide?: boolean; whenEmpty: string } | { text: string });
export type RecordPageInput = { key: string; title: string; name: string; version: number; made: string; sourceHash: string; company?: string; test: boolean; parts: RecordPart[] };

/** A readable copy of structured records. It always says that it is a draft, because only the records themselves are signed. */
export function recordPage(p: RecordPageInput): Page {
  const parts = p.parts.map((x) => `${'wide' in x && x.wide ? '<div class="wide">' : ''}<h2>${escaped(x.heading)}</h2>${x.intro ? `<p>${lines(x.intro)}</p>` : ''}${'details' in x ? details(x.details) : 'text' in x ? `<p>${lines(x.text)}</p>` : x.rows.length ? table(x.columns, x.rows) : `<p>${escaped(x.whenEmpty)}</p>`}${'wide' in x && x.wide ? '</div>' : ''}`);
  return {
    title: `${p.name} of ${p.key}, draft ${p.version}`,
    header: small(`<span style="white-space:nowrap"><b>${escaped(p.key)}, draft ${p.version}</b></span>${cut(p.title)}<b style="color:#b00020;font-size:10pt;white-space:nowrap">DRAFT, not approved</b>${p.test ? testMark : ''}`),
    footer: small(`${cut(p.name)}<span style="white-space:nowrap">Printed copies are not controlled</span>${pageNumber}`),
    body: `<h1>${escaped(p.name)}: ${escaped(p.title)}</h1>${details([...(p.company ? [['Company', p.company] as [string, string]] : []), ['Change', p.key], ['Draft', String(p.version)], ['Made', p.made], ['State of the records', p.sourceHash], ['Approval', 'Draft. The records in the system count, and they are approved there.']])}${parts.join('')}`,
  };
}
