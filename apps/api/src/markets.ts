import type { Market, MarketsNow } from '@qms/change';
import type { Db, EvidenceService, ItemService, TraceService } from '@qms/kernel';
import { markets, type ProductDefinition } from '@qms/product';
import type { Topic } from '@qms/regulatory';

type Sources = { items: ItemService; trace: TraceService; product: ProductDefinition };
const inUse = async ({ items }: Sources, db: Db, itemId: string) => [await items.released(db, itemId), await items.open(db, itemId)].flatMap((r) => (r ? [r] : []));

/** The products that a record belongs to: by its own field, through its FMEA, or through the control it concludes on. Empty for a record of the whole company. */
export async function productsOf(s: Sources, db: Db, itemId: string): Promise<string[]> {
  const item = await s.items.item(db, itemId), found = new Set<string>();
  if (item.type === s.product.products.type) return [itemId];
  for (const r of await inUse(s, db, itemId)) {
    const content = (await s.items.handler(item.type).loadContent(db, r.id)) as { productItemId?: string | null; fmeaItemId?: string };
    if (content.productItemId) found.add(content.productItemId);
    else if (content.fmeaItemId) for (const p of await productsOf(s, db, content.fmeaItemId)) found.add(p);
    else for (const l of await s.trace.links(db, { dependentRevisionIds: [r.id] })) if (l.type === 'concludes_on') for (const p of await productsOf(s, db, l.upstreamItemId)) found.add(p);
  }
  return [...found];
}

const asSeen = ({ code, name, authority, laterReport }: (typeof markets)[number]): Market => ({ code, name, authority, laterReport });
/**
 * The markets that a change of these records concerns. A market counts as soon as a draft of the product names it, and until
 * no released revision does any more. A record of no product concerns every product. When in doubt, more markets are asked about, never fewer.
 */
export async function marketsFor(s: Sources, db: Db, itemIds: string[]): Promise<MarketsNow> {
  const products = new Set<string>(), problems: string[] = [], codes = new Set<string>();
  let everyProduct = itemIds.length === 0;
  for (const id of itemIds) { const own = await productsOf(s, db, id); if (own.length) own.forEach((p) => products.add(p)); else everyProduct = true; }
  const chosen = async (id: string) => { const all = []; for (const r of await inUse(s, db, id)) all.push(...((await s.product.products.load(db, r.id)).markets ?? [])); return all; };
  for (const id of products) {
    const own = await chosen(id);
    if (!own.length) problems.push(`${(await s.items.item(db, id)).key} does not say which markets it is meant for, so nobody can tell which rules this change must follow; change the product first, or in this plan (MKT-2)`);
    for (const m of own) codes.add(m.market);
  }
  if (everyProduct) for (const { item } of await s.product.products.list(db)) for (const m of await chosen(item.id)) codes.add(m.market);
  if (everyProduct && !codes.size) for (const m of markets) codes.add(m.code);
  return { markets: markets.filter((m) => codes.has(m.code)).map(asSeen), problems };
}

type Near = { key: string; name: string; /** What the person confirms to have read, as in a market file. */ version: string; label: string };
/** Which records usually answer a topic: by their kind, or for documents and stored files by a word in the title. */
const usual: Partial<Record<Topic, { kinds?: string[]; words?: RegExp }>> = {
  description: { kinds: ['product.product', 'product.bom'], words: /descri|intended|overview/i }, classification: { kinds: ['product.product'], words: /classif/i }, general: { words: /gspr|general safety|essential|special control|equivalen/i }, standards: { words: /standard|ISO|IEC|\bGB\b|\bYY\b/ },
  specification: { kinds: ['design.input'], words: /specification|technical requirement/i }, risk: { kinds: ['risk.plan', 'risk.fmea', 'risk.evaluation'], words: /risk/i }, design: { kinds: ['design.output', 'design.transfer', 'product.bom'], words: /manufactur|process|drawing/i }, verification: { kinds: ['verification.protocol'], words: /test|verification|validation/i },
  biocompatibility: { words: /bio|10993|16886/i }, sterility: { words: /steril|shelf|packag|stabil/i }, electrical: { words: /electric|emc|60601|9706/i }, software: { words: /software|cyber|62304/i }, usability: { words: /usab|human factor|62366/i }, clinical: { words: /clinic/i },
  labelling: { words: /label|instruction|ifu/i }, identification: { words: /udi|identification/i }, quality_system: { kinds: ['documents.procedure'], words: /13485|quality/i }, representative: { words: /representative|agent|mandate|compliance/i }, approval: { words: /certificate|clearance|approval|declaration|registration|exempt|510/i },
  registration: { words: /registration|listing|filing/i }, surveillance: { words: /surveillance|complaint|post-market/i }, vigilance: { words: /vigilan|recall|incident|adverse|correction/i },
};
const written = /^documents\.(document|controlled_file)$/, MOST = 12;

/** Released records of a product that may answer a topic, and its approved tests. They only save typing: a person decides what shows a requirement. */
export async function nearby(s: Sources & { evidence: EvidenceService }, db: Db, productItemId: string): Promise<Partial<Record<Topic, Near[]>>> {
  const all: (Near & { type: string })[] = [], protocols: string[] = [];
  for (const { type } of s.items.handlers()) {
    if (!written.test(type) && !Object.values(usual).some((u) => u.kinds?.includes(type))) continue;
    for (const { item, released } of await s.items.list(db, type)) {
      if (!released) continue;
      const content = released.content as Record<string, unknown>;
      if (type === 'product.product' ? item.id !== productItemId : 'productItemId' in content && content.productItemId !== productItemId && content.productItemId !== null) continue;
      if (type === 'verification.protocol') protocols.push(released.id);
      all.push({ type, key: item.key, name: String(content.title ?? content.name ?? content.statement ?? content.scope ?? content.result ?? ''), version: released.id, label: released.label });
    }
  }
  const tests = (await s.evidence.madeWith(db, protocols)).filter((t) => t.approved && !t.limits.length && !t.replaced), result: Partial<Record<Topic, Near[]>> = {};
  for (const [topic, { kinds, words }] of Object.entries(usual) as [Topic, NonNullable<(typeof usual)[Topic]>][]) {
    const found = all.filter((r) => kinds?.includes(r.type) || (written.test(r.type) && words?.test(r.name))).map(({ key, name, version, label }) => ({ key, name, version, label }));
    if (topic === 'verification') found.push(...tests.map((t) => ({ key: t.key, name: 'Approved test', version: t.hash, label: '' })));
    if (found.length) result[topic] = found.slice(0, MOST);
  }
  return result;
}
