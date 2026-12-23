import type { Fields, ReadRecord } from '@qms/ai-work';
import { DomainError, ensure, found, revisionLabel, type Db, type Item, type Revision } from '@qms/kernel';
import { typeName } from '../audit-package/labels.ts';
import type { Services } from '../services.ts';
import { allReads, type Reads } from './task-types.ts';

export type Shown = { id: string; kind: string; revision: string; status: string; hash: string; content: Fields };
const PART = 'product.part', BOM = 'product.bom', OUTPUT = 'design.output', PROCEDURE = 'documents.procedure';
const plain = (text: string) => text.trim().toLowerCase();
/** One line per part, so that a person can read and correct it. */
export const lineText = (part: string, l: { quantity: string; unit: string; note: string }) => [part, l.quantity, l.unit, ...(l.note ? [l.note] : [])].join(' | ');

/**
 * What an agent can look up for one assignment (AIW-3): records of its product in their current revision, and released procedures.
 * Records marked for personal data stay out (AIW-7), and so do ratings and conclusions about risk. Everything read is noted for the log.
 */
export class AgentLibrary {
  readonly reads: ReadRecord[] = [];
  readonly #s: Services;
  readonly #db: Db;
  readonly #productItemId: string;
  readonly #changeRequestId: string | null;
  readonly #kinds: Reads;
  constructor(s: Services, db: Db, at: { productItemId: string; changeRequestId: string | null }) {
    this.#s = s; this.#db = db; this.#productItemId = at.productItemId; this.#changeRequestId = at.changeRequestId; this.#kinds = agentReads(s);
  }

  /** By number, by part number or by drawing number. */
  async show(name: string, kind?: string): Promise<{ shown: Shown; item: Item; revision: Revision }> {
    const item = await this.find(name, kind), revision = found(await currentFor(this.#s, this.#db, item.id, this.#changeRequestId), item.key);
    return { shown: await this.#read(item, revision), item, revision };
  }
  async find(name: string, kind?: string): Promise<Item> {
    const items = this.#s.items, wrong = () => new DomainError(`there is no ${kind ? typeName(kind).toLowerCase() : 'record'} "${name}" that this assignment can read`, { kind: 'not_found', rule: 'AIW-3' });
    let item = /^[A-Z]{1,5}-\d+$/.test(name.trim()) ? await items.byKey(this.#db, name.trim()).catch(() => undefined) : undefined;
    if (!item && (!kind || kind === PART || kind === OUTPUT)) {
      const all = [];
      if (kind !== OUTPUT) for (const x of await this.#s.product.parts.list(this.#db)) { const p = (x.open ?? x.released)!.content as unknown as { partNumber: string; name: string; productItemId: string }; if (p.productItemId === this.#productItemId && [p.partNumber, p.name].some((t) => plain(t) === plain(name))) all.push(x.item); }
      if (kind !== PART) for (const x of await this.#s.design.outputs.list(this.#db)) { const o = (x.open ?? x.released)!.content as unknown as { documentNumber: string; productItemId: string }; if (o.productItemId === this.#productItemId && plain(o.documentNumber) === plain(name)) all.push(x.item); }
      ensure(all.length <= 1, `"${name}" is not clear: ${all.map((x) => x.key).join(', ')}. Use the record number`);
      item = all[0];
    }
    // The same answer whether it does not exist or is out of reach, so that nothing can be guessed.
    if (!item || (kind && item.type !== kind) || !(await this.#mayRead(item))) throw wrong();
    return item;
  }
  async #mayRead(item: Item): Promise<boolean> {
    if (!this.#kinds[item.type] || (await this.#s.personalData.of(this.#db, item.id))) return false;
    const revision = await currentFor(this.#s, this.#db, item.id, this.#changeRequestId);
    if (!revision) return false;
    const { productItemId } = await this.#kinds[item.type]!.read(this.#db, revision.id);
    return item.id === this.#productItemId || productItemId === this.#productItemId || (productItemId === null && item.type === 'documents.controlled_file');
  }
  async #read(item: Item, revision: Revision): Promise<Shown> {
    const kind = this.#kinds[item.type]!, { content } = await kind.read(this.#db, revision.id), shown = { id: item.key, kind: kind.name, revision: revisionLabel(revision.number), status: revision.status, hash: revision.contentHash, content };
    this.note(item, revision);
    return shown;
  }
  note(item: Item, revision: Revision): void { if (!this.reads.some((r) => r.revisionId === revision.id)) this.reads.push({ key: item.key, itemId: item.id, revisionId: revision.id, label: revisionLabel(revision.number), hash: revision.contentHash }); }

  /** Everything directly connected. What cannot be read is still named by its number, so that nothing is overlooked. */
  async next(itemId: string) {
    const all = [];
    for (const n of await this.#s.trace.neighbors(this.#db, itemId)) all.push({ record: n.item.key, kind: typeName(n.item.type), relation: n.relation, readable: await this.#mayRead(n.item) });
    return all;
  }
  /** Links with their state. A suspect link needs a person's decision. */
  async links(itemId: string) {
    const { upstream, downstream } = await this.#s.trace.around(this.#db, itemId);
    return [...upstream, ...downstream].map((l) => ({ from: l.dependentKey, relation: l.type.replaceAll('_', ' '), to: l.upstreamKey, state: l.state === 'suspect' ? 'needs a check by a person' : 'confirmed by a person' }));
  }
  async all(kinds?: string[]): Promise<{ record: string; kind: string; revision: string; status: string; title: string; type: string; itemId: string }[]> {
    const result = [];
    for (const type of kinds ?? Object.keys(this.#kinds)) for (const { item } of await this.#s.items.list(this.#db, type)) {
      if (!(await this.#mayRead(item))) continue;
      const revision = (await currentFor(this.#s, this.#db, item.id, this.#changeRequestId))!, { content } = await this.#kinds[type]!.read(this.#db, revision.id);
      result.push({ record: item.key, kind: typeName(type), revision: revisionLabel(revision.number), status: revision.status, title: (content.partNumber ? `${content.partNumber} ${content.name}` : content.name ?? content.title ?? content.statement ?? content.description ?? content.functionOrStep ?? content.scope ?? '').slice(0, 200), type, itemId: item.id });
    }
    return result;
  }
  /** Records around one, step by step, so that an agent sees the design context without reading everything. */
  async around(start: Item, steps: number, limit = 60): Promise<{ records: Shown[]; notRead: string[] }> {
    const seen = new Set([start.id]), records: Shown[] = [], notRead: string[] = [];
    let edge = [start];
    for (let step = 0; step <= steps && edge.length; step++) {
      const nextEdge: Item[] = [];
      for (const item of edge) {
        if (!(await this.#mayRead(item)) || records.length >= limit) { notRead.push(item.key); continue; }
        records.push(await this.#read(item, (await currentFor(this.#s, this.#db, item.id, this.#changeRequestId))!));
        if (step < steps) for (const n of await this.#s.trace.neighbors(this.#db, item.id)) if (!seen.has(n.item.id)) { seen.add(n.item.id); nextEdge.push(n.item); }
      }
      edge = nextEdge;
    }
    return { records, notRead };
  }
  /** Only the counts and outcomes that people signed. */
  async tested(itemIds: Set<string>) {
    const tests = [];
    for (const c of await this.#s.verification.coverage(this.#db)) if (itemIds.has(c.itemId)) { const now = (await this.#s.items.released(this.#db, c.itemId)) ?? (await this.#s.items.open(this.#db, c.itemId)); tests.push({ record: (await this.#s.items.item(this.#db, c.itemId)).key, test: c.key, state: `${c.signed ? c.outcome : 'not signed yet'}${c.approved ? ', approved as evidence' : ', not approved as evidence'}${c.testedHash === now?.contentHash ? '' : ', against an earlier version of the requirement'}` }); }
    return tests;
  }
  async procedures() { return this.#s.procedures.inForce(this.#db); }
  async procedure(name: string) {
    const p = (await this.procedures()).find((x) => [x.key, x.number].some((n) => plain(n) === plain(name)));
    if (!p) throw new DomainError(`there is no released procedure or work instruction "${name}"`, { kind: 'not_found' });
    this.note(await this.#s.items.item(this.#db, p.itemId), await this.#s.items.revision(this.#db, p.revisionId));
    return p;
  }
}

/** The revision an agent works with: the draft of its own change or of something never released, otherwise the released one. */
export async function currentFor(s: Services, db: Db, itemId: string, changeRequestId: string | null): Promise<Revision | undefined> {
  const released = await s.items.released(db, itemId), open = await s.items.open(db, itemId);
  return open && (!released || (changeRequestId !== null && (await s.changes.holderOf(db, itemId))?.id === changeRequestId)) ? open : released;
}

/** The kinds that a task can read, with structure and transfers. Conclusions about risk stay out. */
function agentReads(s: Services): Reads {
  const { 'risk.control_conclusion': _, 'risk.evaluation': _e, ...reads } = allReads(s), keyOf = async (db: Db, id: string | null) => (id ? (await s.items.item(db, id)).key : null);
  return {
    ...reads,
    [OUTPUT]: { name: 'Design output', read: async (db, id) => { const { productItemId, partItemId, title, documentNumber, documentRevision, documentLocation } = await s.design.outputs.load(db, id); return { productItemId, content: { part: await keyOf(db, partItemId), title, documentNumber, documentRevision, documentLocation } }; } },
    [BOM]: { name: 'BOM', read: async (db, id) => { const b = await s.product.boms.load(db, id), lines = []; for (const l of b.lines) lines.push(lineText((await keyOf(db, l.partItemId))!, l)); return { productItemId: b.productItemId, content: { assembly: await keyOf(db, b.assemblyItemId), name: b.name, lines: lines.join('\n') } }; } },
    [s.design.transfers.type]: { name: 'Design transfer', read: async (db, id) => { const { productItemId, partItemId, ...t } = await s.design.transfers.load(db, id); return { productItemId, content: { part: await keyOf(db, partItemId), ...t } }; } },
    [s.verification.protocols.type]: { name: 'Protocol', read: async (db, id) => { const { productItemId, title, purpose, method, sampleSize, sampleRationale } = await s.verification.protocols.load(db, id); return { productItemId, content: { purpose, title, method, sampleSize: sampleSize === null ? null : String(sampleSize), sampleRationale } }; } },
    [PROCEDURE]: { name: 'Procedure', read: async (db, id) => { const { number, title, purpose } = await s.procedures.procedures.load(db, id); return { productItemId: null, content: { number, title, purpose } }; } },
  };
}
