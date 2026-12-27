import { oldNumbersOf, type Db } from '@qms/kernel';
import { fieldName, typeName } from './audit-package/labels.ts';
import { shownTitle } from './record-titles.ts';
import type { Services } from './services.ts';

export type Hit = { at: 'item' | 'record' | 'change' | 'package' | 'evidence' | 'file' | 'part_number' | 'batch'; id: string; key: string; kind: string; title: string; status: string; revision: string | null; place: { field: string; text: string } | null; exact: boolean };
type Text = { field: string; text: string };
type Candidate = Omit<Hit, 'place' | 'exact'> & { numbers: string[]; texts: Text[] };

const LIMIT = 100, AROUND = 70, plain = (text: string) => text.normalize('NFKC');
/** Not words that a person wrote in this record: identifiers, and the copies of other records in a design review. */
const technical = /^([\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}|[\da-f]{64})$/i, copies = ['reviewed'];

function textsIn(value: unknown, field: string): Text[] {
  if (typeof value === 'string') return value.trim() && !technical.test(value) ? [{ field, text: plain(value) }] : [];
  if (Array.isArray(value)) return value.flatMap((v) => textsIn(v, field));
  if (value === null || typeof value !== 'object') return [];
  // A sentence is stored in pieces wherever its style changes.
  if ('runs' in value) return [{ field, text: plain((value.runs as { text?: string; record?: string }[]).map((r) => r.text ?? r.record ?? '').join('')) }];
  return Object.values(value).flatMap((v) => textsIn(v, field));
}
const textsOf = (content: object): Text[] => Object.entries(content).flatMap(([name, value]) => (copies.includes(name) ? [] : textsIn(value, fieldName(name))));

function around(text: string, words: string[]): string {
  const lower = text.toLowerCase(), at = Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0));
  const from = Math.max(0, at - AROUND), to = Math.min(text.length, at + 2 * AROUND);
  return `${from > 0 ? '…' : ''}${text.slice(from, to).replace(/\s+/g, ' ')}${to < text.length ? '…' : ''}`;
}

/**
 * Finds records whose number or text holds every word. It reads what is stored now, without an index that could lag behind.
 * A released revision is preferred over a draft that fits as well, because it is the one in force.
 */
export async function search(s: Services, db: Db, find: string): Promise<{ total: number; hits: Hit[] }> {
  const wanted = plain(find).toLowerCase(), words = wanted.split(/\s+/).filter(Boolean), hits: (Hit & { rank: number })[] = [];
  const consider = ({ numbers, texts, ...c }: Candidate): boolean => {
    const own = [c.key, ...numbers].filter(Boolean).map((n) => plain(n)), title = plain(c.title), all = [...own, title, ...texts.map((t) => t.text)].map((t) => t.toLowerCase());
    if (!words.every((w) => all.some((t) => t.includes(w)))) return false;
    const exact = own.some((n) => n.toLowerCase() === wanted), inTitle = words.every((w) => [...own, title].some((t) => t.toLowerCase().includes(w)));
    const holding = inTitle ? undefined : texts.find((t) => t.text !== title && words.some((w) => t.text.toLowerCase().includes(w) && ![...own, title].some((x) => x.toLowerCase().includes(w))));
    hits.push({ ...c, exact, place: holding ? { field: holding.field, text: around(holding.text, words) } : null, rank: exact ? 0 : inTitle ? 1 : 2 });
    return true;
  };

  const items = await s.items.contents(db), oldNumbers = await oldNumbersOf(db, items.map((i) => i.item.id));
  for (const { item, revisions } of items) for (const r of [...revisions].sort((a, b) => Number(b.status === 'released') - Number(a.status === 'released'))) {
    const content = r.content as Record<string, never>, numbers = [oldNumbers.get(item.id), content.existingNumber, content.documentNumber, content.partNumber, content.number].filter((n) => typeof n === 'string');
    if (consider({ at: 'item', id: item.id, key: item.key, kind: typeName(item.type), title: shownTitle(content), status: r.status, revision: r.label, numbers, texts: textsOf(content) })) break;
  }
  for (const { type } of s.records.handlers()) for (const { record, version, content } of await s.records.contents(db, type)) {
    const c = content as Record<string, never>, title = c.title ?? (c.protocolLabel ? `${c.protocolLabel} on ${c.outputLabel}` : c.description ?? '');
    consider({ at: 'record', id: record.id, key: record.key, kind: typeName(type), title: String(title).slice(0, 200), status: record.cancelledAt ? 'cancelled' : version.status, revision: null, numbers: [], texts: textsOf(c) });
  }
  const requests = new Map((await s.changes.texts(db)).map((r) => [r.id, r]));
  for (const r of await s.changes.list(db)) { const { id: _, key: _k, title: _t, ...texts } = requests.get(r.id)!; consider({ at: 'change', id: r.id, key: r.key, kind: 'Change Request', title: r.title, status: r.closed ? 'closed' : r.released ? 'released' : r.status, revision: null, numbers: [], texts: textsOf(texts) }); }
  for (const p of await s.packages.list(db)) consider({ at: 'package', id: p.id, key: `Package ${p.number}`, kind: 'Package', title: p.title, status: p.status, revision: null, numbers: [], texts: [] });
  for (const e of await s.evidence.sets(db)) consider({ at: 'evidence', id: e.id, key: e.key, kind: 'Evidence approval', title: e.title, status: e.status, revision: null, numbers: [], texts: [] });
  for (const f of await s.files.list(db)) consider({ at: 'file', id: f.id, key: f.key, kind: 'Stored file', title: f.name, status: '', revision: null, numbers: [], texts: textsOf({ description: f.description, origin: f.origin }) });
  for (const n of await s.product.numbers.list(db)) consider({ at: 'part_number', id: n.id, key: n.number, kind: 'Part number', title: n.description, status: n.withdrawnReason ? 'withdrawn' : '', revision: null, numbers: [], texts: [] });
  for (const b of await s.product.batches.list(db)) consider({ at: 'batch', id: b.id, key: b.number, kind: 'Batch number', title: `${b.partNumber} ${b.description}`, status: '', revision: null, numbers: [], texts: [] });

  hits.sort((a, b) => a.rank - b.rank || a.kind.localeCompare(b.kind, 'en') || a.key.localeCompare(b.key, 'en', { numeric: true }));
  return { total: hits.length, hits: hits.slice(0, LIMIT).map(({ rank: _, ...hit }) => hit) };
}
