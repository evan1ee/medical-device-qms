import type { Db, LinkView } from '@qms/kernel';
import type { FmeaLine, Hazard } from '@qms/risk';
import type { Test } from '@qms/verification';
import { typeName } from './audit-package/labels.ts';
import { shownTitle } from './record-titles.ts';
import type { Services } from './services.ts';

type State = LinkView['state'];
export type ChainRow = {
  itemId: string; key: string; kind: string; title: string; status: string; revision: string; here: boolean;
  links: { relation: string; itemId: string; key: string; state: State | null }[];
  tests: { recordId: string; key: string; outcome: string; signed: boolean; approved: boolean; usable: boolean; earlier: boolean }[];
  evidence: { recordId: string; key: string; state: 'current' | 'suspect' }[];
  missing: string[];
};

const NEED = 'design.user_need', INPUT = 'design.input', OUTPUT = 'design.output', HAZARD = 'risk.hazard', LINE = 'risk.fmea_line', CONTROL = 'risk.control', CONCLUSION = 'risk.control_conclusion', TEST = 'verification.test', DEVIATION = 'verification.deviation';
/** From the reason for a requirement to the proof that it is met. */
const order = [NEED, 'risk.plan', HAZARD, LINE, CONTROL, INPUT, OUTPUT, 'verification.protocol', CONCLUSION, 'risk.evaluation'];
const CONCERNS = 'concerns', isCurrent = (status: string) => ['draft', 'in_review', 'released'].includes(status);
type Edge = { from: string; to: string; type: string; key: string; state: State | null };

/** Each edge once, from the record that holds the link. The newest revision decides, as on the Traceability page. */
async function edgesOf(s: Services, db: Db): Promise<{ edges: Edge[]; safety: Set<string> }> {
  const links = await s.trace.current(db), edges: Edge[] = [], safety = new Set<string>();
  await s.items.prime(db, links.map((l) => l.dependentItemId));
  for (const l of links) {
    const open = await s.items.open(db, l.dependentItemId);
    if (!open || open.id === l.dependentRevisionId) edges.push({ from: l.dependentItemId, to: l.upstreamItemId, type: l.type, key: l.upstreamKey, state: l.state });
  }
  // A line names its hazard as part of its content, so there is no link that could need a check.
  for (const { item, revisions } of await s.items.contents(db, { type: LINE })) {
    const { hazardItemId, classification } = revisions[0]!.content as unknown as FmeaLine;
    if (!isCurrent(revisions[0]!.status)) continue;
    if (classification === 'safety') safety.add(item.id);
    if (hazardItemId) edges.push({ from: item.id, to: hazardItemId, type: CONCERNS, key: (await s.items.item(db, hazardItemId)).key, state: null });
  }
  return { edges, safety };
}

/** Everything that leads to these records, and everything that follows from them, but not what only shares a reason with them. */
function reach(edges: Edge[], back: string[], forward: string[]): Set<string> {
  // An FMEA line points to the control that reduces it, but the risk comes first.
  const steps = edges.map((e) => (e.type === 'reduced_by' ? [e.from, e.to] : [e.to, e.from]) as [string, string]);
  const walk = (start: string[], from: 0 | 1) => {
    const seen = new Set(start), next = new Map<string, string[]>();
    for (const step of steps) next.set(step[from], [...(next.get(step[from]) ?? []), step[from === 0 ? 1 : 0]]);
    for (const id of seen) for (const n of next.get(id) ?? []) seen.add(n);
    return seen;
  };
  const found = new Set([...walk(back, 1), ...walk(forward, 0)]);
  // How the requirements and controls on the way are proven belongs to the chain of what is built on them.
  for (const e of edges) if (['checks', 'concludes_on'].includes(e.type) && found.has(e.to)) found.add(e.from);
  return found;
}

async function rowsOf(s: Services, db: Db, { edges, safety }: Awaited<ReturnType<typeof edgesOf>>, ids: Set<string>, hereId: string | null): Promise<ChainRow[]> {
  const items = await s.items.contents(db, { itemIds: [...ids] }), coverage = await s.verification.coverage(db, ids), rows: (ChainRow & { type: string })[] = [];
  const conclusions = new Map(items.filter((i) => i.item.type === CONCLUSION).map((i) => [i.item.id, i.revisions[0]!.content as unknown as { aspect: string; result: string }]));
  for (const { item, revisions } of items) {
    const newest = revisions[0]!, content = newest.content as Record<string, never>, own = edges.filter((e) => e.from === item.id), using = edges.filter((e) => e.to === item.id), missing: string[] = [];
    const tests = coverage.filter((c) => c.itemId === item.id).map((c) => ({ recordId: c.testId, key: c.key, outcome: c.outcome, signed: c.signed, approved: c.approved, usable: c.usable, earlier: !revisions.some((r) => r.contentHash === c.testedHash) }));
    // Only what the Traceability page and the overall risk evaluation call missing too. Whether that is acceptable, a person decides.
    if (isCurrent(newest.status)) {
      if (item.type === NEED && !using.some((e) => e.type === 'derived_from')) missing.push('No design input');
      if (item.type === INPUT) {
        if (!own.some((e) => e.type === 'derived_from') && !content.otherSource) missing.push('No source');
        if (!using.some((e) => e.type === 'fulfills')) missing.push('No design output');
        if (tests.length === 0) missing.push('No test');
      }
      if (item.type === HAZARD && (content as unknown as Hazard).applicability === 'applies' && !using.some((e) => safety.has(e.from))) missing.push('No safety line');
      if (item.type === CONTROL && using.some((e) => safety.has(e.from))) {
        const yes = using.flatMap((e) => conclusions.get(e.from) ?? []).filter((c) => c.result === 'yes').map((c) => c.aspect);
        for (const aspect of ['implemented', 'effective']) if (!yes.includes(aspect)) missing.push(`Not concluded as ${aspect}`);
      }
    }
    const evidence = item.type === CONCLUSION ? (await s.evidence.links(db, { dependentRevisionIds: [newest.id] })).map((l) => ({ recordId: l.recordId, key: l.recordKey, state: l.state })) : [];
    rows.push({ type: item.type, itemId: item.id, key: item.key, kind: typeName(item.type), title: shownTitle(content), status: newest.status, revision: newest.label, here: item.id === hereId, links: own.map((e) => ({ relation: e.type, itemId: e.to, key: e.key, state: e.state })), tests, evidence, missing });
  }
  const place = (type: string) => (order.includes(type) ? order.indexOf(type) : order.length);
  return rows.sort((a, b) => place(a.type) - place(b.type) || a.key.localeCompare(b.key, 'en', { numeric: true })).map(({ type: _, ...row }) => row);
}

export async function chainOfItem(s: Services, db: Db, itemId: string): Promise<ChainRow[]> {
  await s.items.item(db, itemId);
  const all = await edgesOf(s, db);
  return rowsOf(s, db, all, reach(all.edges, [itemId], [itemId]), itemId);
}

/** What a test proves, and the conclusions that rely on it. A deviation shows the chain of its test. */
export async function chainOfRecord(s: Services, db: Db, recordId: string): Promise<ChainRow[]> {
  const load = async (id: string) => { const { type } = await s.records.record(db, id); return { type, content: await s.records.handler(type).loadContent(db, (await s.records.latest(db, id)).id) }; };
  let { type, content } = await load(recordId), testId = recordId;
  if (type === DEVIATION) { testId = (content as { testId: string }).testId; ({ type, content } = await load(testId)); }
  if (type !== TEST) return [];
  const { outputItemId, protocolItemId, checks } = content as unknown as Test, relying = (await s.evidence.links(db, { recordId: testId })).filter((l) => isCurrent(l.dependentStatus)).map((l) => l.dependentItemId), all = await edgesOf(s, db);
  return rowsOf(s, db, all, reach(all.edges, [outputItemId, protocolItemId, ...checks.map((c) => c.itemId), ...relying], []), null);
}
