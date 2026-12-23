import type { Fields, RecordLink, TaskType } from '@qms/ai-work';
import { PLAN, type ChangeRequests } from '@qms/change';
import type { Design, DesignInput } from '@qms/design';
import type { ControlledFiles, Documents } from '@qms/documents';
import { ensure, found, type Db, type EvidenceService, type ItemService, type TraceService } from '@qms/kernel';
import type { ProductDefinition } from '@qms/product';
import type { RiskManagement } from '@qms/risk';
import type { Verification } from '@qms/verification';

type InputFields = Omit<DesignInput, 'productItemId'>;
export type Reads = TaskType['reads'];
type Contexts = { items: ItemService; trace: TraceService; product: ProductDefinition; design: Design; risk: RiskManagement; verification: Verification; documents: Documents; controlledFiles: ControlledFiles; changes: ChangeRequests; evidence: EvidenceService };

const designReads = ({ product, design }: Pick<Contexts, 'product' | 'design'>): Reads => ({
  [product.products.type]: { name: 'Product', read: async (db, id) => { const { name, description } = await product.products.load(db, id); return { productItemId: null, content: { name, description } }; } },
  [design.userNeeds.type]: { name: 'User need', read: async (db, id) => { const { productItemId, statement, source } = await design.userNeeds.load(db, id); return { productItemId, content: { statement, source } }; } },
  [design.inputs.type]: { name: 'Design input', read: async (db, id) => { const { productItemId, ...content } = await design.inputs.load(db, id); return { productItemId, content }; } },
});

/** Design inputs from an engineer's notes, user needs and risk controls. Suggestions become drafts through the same use cases as typed ones. */
export const draftDesignInputs = ({ items, product, design, risk }: Pick<Contexts, 'items' | 'product' | 'design' | 'risk'>): TaskType => {
  const reads: Reads = {
    ...designReads({ product, design }),
    // Its assessment of new hazards stays out, because this task does not need it.
    [risk.controls.type]: { name: 'Risk control', read: async (db, id) => { const { productItemId, description, type } = await risk.controls.load(db, id); return { productItemId, content: { description, type } }; } },
  };
  return {
    type: 'draft_design_inputs', afterFirstAssessment: false, reads,
    async begin(db, { productItemId, notes, readRevisionIds, reviseRevisionIds }) {
      ensure(notes.trim() || readRevisionIds.length || reviseRevisionIds.length, 'give the agent notes or at least one record to work from');
      const item = await items.item(db, productItemId ?? '00000000-0000-0000-0000-000000000000'); ensure(item.type === product.products.type, 'that is not a product');
      const revision = found((await items.released(db, item.id)) ?? (await items.open(db, item.id)), 'product');
      for (const id of reviseRevisionIds) { const r = await items.revision(db, id), x = await items.item(db, r.itemId); ensure(x.type === design.inputs.type && r.status === 'draft', `${x.key} is not a draft that this kind of task can change`); }
      return { productItemId: item.id, changeRequestId: null, revisionIds: [revision.id, ...readRevisionIds, ...reviseRevisionIds], reviseRevisionIds, more: { product: item.key } };
    },
    draft: {
      async look(db, { snapshot }, target) {
        if (!target) return { itemId: null, before: undefined, now: undefined, outdated: [], blocked: null };
        const open = await items.open(db, target.itemId);
        return {
          itemId: target.itemId, before: snapshot.records.find((r) => r.id === target.key)?.content, now: open ? (await reads[design.inputs.type]!.read(db, open.id)).content : undefined, outdated: [],
          blocked: open?.status === 'draft' ? null : `${target.key} is no longer a draft, so this suggestion can only be rejected`,
        };
      },
      async write(tx, { productItemId }, target, content, reason) {
        if (!target) return design.inputs.create(tx, { productItemId: productItemId!, ...inputFields(content) });
        const draft = found(await items.open(tx.db, target.itemId), 'draft'), before = await design.inputs.load(tx.db, draft.id);
        await design.inputs.edit(tx, draft.id, { productItemId: before.productItemId, ...inputFields(content) }, draft.contentHash, reason);
        return { itemId: target.itemId, revisionId: draft.id };
      },
    },
  };
};
const inputFields = (c: Fields): InputFields => ({ statement: c.statement ?? '', otherSource: c.otherSource ?? '', acceptanceCriterion: c.acceptanceCriterion ?? '', lowerLimit: c.lowerLimit ?? null, upperLimit: c.upperLimit ?? null, unit: c.unit ?? '' });

/** Every kind of record that a task can be about, with only the texts an agent needs. Ratings and acceptability stay with people. */
export const allReads = ({ items, product, design, risk, verification, documents, controlledFiles }: Omit<Contexts, 'trace' | 'changes' | 'evidence'>): Reads => {
  const ofFmea = async (db: Db, fmeaItemId: string) => (await risk.fmeas.load(db, found((await items.released(db, fmeaItemId)) ?? (await items.open(db, fmeaItemId)), 'FMEA').id)).productItemId;
  return {
    ...designReads({ product, design }),
    [product.parts.type]: { name: 'Part', read: async (db, id) => { const { productItemId, partNumber, name } = await product.parts.load(db, id); return { productItemId, content: { partNumber, name } }; } },
    [design.outputs.type]: { name: 'Design output', read: async (db, id) => { const { productItemId, partItemId, title, documentNumber, documentRevision } = await design.outputs.load(db, id); return { productItemId, names: [partItemId], content: { title, documentNumber, documentRevision } }; } },
    [risk.plans.type]: { name: 'Risk Plan', read: async (db, id) => { const { productItemId, scope, reviewNeeds } = await risk.plans.load(db, id); return { productItemId, content: { scope, reviewNeeds } }; } },
    [risk.hazards.type]: { name: 'Hazard', read: async (db, id) => { const { productItemId, name, description, applicability, rationale } = await risk.hazards.load(db, id); return { productItemId, content: { name, description, applicability, rationale } }; } },
    [risk.fmeas.type]: { name: 'FMEA', read: async (db, id) => { const { productItemId, name, type, scope } = await risk.fmeas.load(db, id); return { productItemId, content: { name, type, scope } }; } },
    [risk.lines.type]: { name: 'FMEA line', read: async (db, id) => { const { fmeaItemId, hazardItemId, functionOrStep, triggerType, trigger, cause, hazardousSituation, harm, classification } = await risk.lines.load(db, id); return { productItemId: await ofFmea(db, fmeaItemId), names: [fmeaItemId, hazardItemId], content: { functionOrStep, triggerType, trigger, cause, hazardousSituation, harm, classification } }; } },
    [risk.controls.type]: { name: 'Risk control', read: async (db, id) => { const { productItemId, description, type, newHazardsAssessment } = await risk.controls.load(db, id); return { productItemId, content: { description, type, newHazardsAssessment } }; } },
    [risk.conclusions.type]: { name: 'Control conclusion', read: async (db, id) => { const { aspect, rationale } = await risk.conclusions.load(db, id); return { productItemId: null, content: { aspect, rationale } }; } },
    [risk.evaluations.type]: { name: 'Overall evaluation', read: async (db, id) => { const { productItemId, rationale } = await risk.evaluations.load(db, id); return { productItemId, content: { rationale } }; } },
    [verification.protocols.type]: { name: 'Protocol', read: async (db, id) => { const { productItemId, title, purpose, method } = await verification.protocols.load(db, id); return { productItemId, content: { title, purpose, method } }; } },
    [documents.documents.type]: { name: 'Document', read: async (db, id) => { const { productItemId, title, existingNumber } = await documents.documents.load(db, id); return { productItemId, content: { title, existingNumber } }; } },
    [controlledFiles.files.type]: { name: 'Controlled file', read: async (db, id) => { const { productItemId, title, source, issuer, existingNumber, issuedRevision } = await controlledFiles.files.load(db, id); return { productItemId, content: { title, source, issuer, existingNumber, issuedRevision } }; } },
  };
};

/**
 * Records that a change may also affect, after a person's own first assessment (AIW-5). The agent can only name them.
 * Ratings, conclusions about risk and whether a record is unaffected stay with people.
 */
export const proposeChangeImpacts = (contexts: Contexts): TaskType => {
  const { items, trace, changes } = contexts, reads: Reads = {
    ...allReads(contexts),
    [changes.plans.content.type]: { name: 'Change Plan', ownText: true, read: async (db, id) => { const { goal, risk, tests } = await changes.plans.content.load(db, id); return { productItemId: null, content: { goal, risk, tests } }; } },
  };
  const now = async (db: Db, itemId: string) => (await items.released(db, itemId)) ?? (await items.open(db, itemId));
  return {
    type: 'propose_change_impacts', afterFirstAssessment: true, reads,
    async begin(db, { changeRequestId, readRevisionIds, reviseRevisionIds }) {
      ensure(changeRequestId, 'choose a Change Request'); ensure(reviseRevisionIds.length === 0, 'an agent cannot change a record in this kind of task');
      const plan = await changes.plans.find(db, changeRequestId);
      ensure(plan?.draft?.status === 'draft', 'the Change Request has no Change Plan in work', 'AIW-5');
      const { impacts } = await changes.plans.content.load(db, plan.draft.id), chosen = new Map<string, string>(), products = new Set<string>();
      for (const id of readRevisionIds) {
        const r = await items.revision(db, id), item = await items.item(db, r.itemId);
        ensure((await now(db, item.id))?.id === id, `${item.key} has changed; choose its current revision`); ensure(item.type !== PLAN, `${item.key} is not used in this kind of task`);
        chosen.set(item.id, id);
      }
      // What the person already decided on always belongs to the task.
      for (const i of impacts) { const r = await now(db, i.itemId); if (r && reads[(await items.item(db, i.itemId)).type]) chosen.set(i.itemId, r.id); }
      for (const [itemId, id] of chosen) { const p = (await reads[(await items.item(db, itemId)).type]?.read(db, id))?.productItemId; if (p) products.add(p); }
      for (const p of products) if (!chosen.has(p)) chosen.set(p, found(await now(db, p), 'product').id);
      const links: RecordLink[] = [], keyOf = async (itemId: string) => (await items.item(db, itemId)).key;
      for (const itemId of chosen.keys()) for (const n of await trace.neighbors(db, itemId)) if (chosen.has(n.item.id)) links.push({ from: n.item.key, relation: n.relation, to: await keyOf(itemId) });
      const changing = new Set(impacts.filter((i) => i.changes).map((i) => i.itemId));
      return {
        productItemId: null, changeRequestId, revisionIds: [plan.draft.id, ...chosen.values()], reviseRevisionIds: [...chosen].filter(([itemId]) => !changing.has(itemId)).map(([, id]) => id),
        more: {
          product: null, links, firstAssessment: {
            plan: plan.item.key, requests: (await changes.asks(db, changeRequestId)).map(({ key, ...r }) => ({ id: key, ...r })),
            decided: impacts.map((i) => ({ record: i.key, decision: i.changes ? 'changes' as const : 'stays' as const, note: i.note })),
          },
        },
      };
    },
    draft: {
      async look(db, { changeRequestId, snapshot }, target) {
        const plan = await changes.plans.find(db, changeRequestId!), key = snapshot.firstAssessment!.plan, inWork = plan?.draft?.status === 'draft', shown = plan?.draft ?? plan?.released;
        const impact = shown && target && (await changes.plans.content.load(db, shown.id)).impacts.find((i) => i.itemId === target.itemId), decided = snapshot.firstAssessment!.decided.find((d) => d.record === target?.key);
        const before = decided && { decision: decided.decision, note: decided.note }, current = impact && { decision: impact.changes ? 'changes' : 'stays', note: impact.note };
        return {
          itemId: plan?.item.id ?? null, before, now: current, outdated: before?.decision === current?.decision && before?.note === current?.note ? [] : [`the decision about ${target?.key} in ${key}`],
          blocked: !inWork ? `${key} is no longer a draft, so this suggestion can only be rejected` : target && !(await now(db, target.itemId)) ? `${target.key} was withdrawn, so this suggestion can only be rejected` : null,
        };
      },
      async write(tx, { changeRequestId }, target, { decision, note }, reason) {
        ensure(decision === 'changes' || decision === 'stays', 'decide whether the record changes'); ensure(note?.trim(), 'say what will change, or why the record is not affected');
        return changes.plans.decideOn(tx, changeRequestId!, { itemId: target!.itemId, changes: decision === 'changes', note: note! }, reason);
      },
    },
  };
};

/**
 * Looks for missing or doubtful connections between the records of one product. The agent sees the links and which tests exist,
 * but it neither makes nor clears a link (TRC-3), and an accepted gap changes no record.
 */
export const checkTraceability = (contexts: Contexts): TaskType => {
  const { items, trace, evidence, product, verification } = contexts, reads = allReads(contexts);
  return {
    type: 'check_traceability', afterFirstAssessment: false, reads, draft: null,
    async begin(db, { productItemId, readRevisionIds, reviseRevisionIds }) {
      ensure(productItemId, 'choose a product'); ensure(reviseRevisionIds.length === 0, 'an agent cannot change a record in this kind of task');
      const item = await items.item(db, productItemId); ensure(item.type === product.products.type, 'that is not a product');
      const own = found((await items.open(db, item.id)) ?? (await items.released(db, item.id)), 'product'), revisionIds = [own.id];
      for (const id of readRevisionIds) if ((await items.revision(db, id)).itemId !== item.id) revisionIds.push(id);
      ensure(revisionIds.length > 1, 'choose the records to check');
      return { productItemId: item.id, changeRequestId: null, revisionIds, reviseRevisionIds: revisionIds, more: { product: item.key } };
    },
    async links(db, records) {
      const ids = records.map((r) => r.revisionId), keys = new Map(records.map((r) => [r.itemId, r.key])), chosen = new Set(ids), links: RecordLink[] = [];
      const kindOf = async (itemId: string) => reads[(await items.item(db, itemId)).type]?.name.toLowerCase() ?? 'record';
      const nameOf = async (itemId: string) => keys.get(itemId) ?? `a ${await kindOf(itemId)} outside this task`;
      const words = (type: string) => ({ derived_from: 'is derived from', reduced_by: 'is reduced by', evaluated_under: 'was evaluated under', concludes_on: 'concludes on', shown_by: 'is shown by' }[type] ?? type.replaceAll('_', ' '));
      for (const l of await trace.links(db, { dependentRevisionIds: ids })) links.push({ from: l.dependentKey, relation: words(l.type), to: await nameOf(l.upstreamItemId), state: l.state === 'suspect' ? 'needs a check, because the content changed' : 'confirmed by a person', ...(keys.has(l.upstreamItemId) ? { rationale: l.rationale ?? '' } : {}) });
      // Links from records that were left out. Without them, the agent would report gaps that are none.
      for (const l of await trace.links(db, { upstreamItemIds: [...keys.keys()] })) if (!chosen.has(l.dependentRevisionId) && !keys.has(l.dependentItemId) && ['draft', 'in_review', 'released'].includes(l.dependentStatus)) links.push({ from: await nameOf(l.dependentItemId), relation: words(l.type), to: l.upstreamKey });
      for (const r of records) for (const id of (await reads[(await items.item(db, r.itemId)).type]?.read(db, r.revisionId))?.names ?? []) if (id) links.push({ from: r.key, relation: 'names', to: await nameOf(id) });
      const hashes = new Map<string, string>(); for (const r of records) hashes.set(r.itemId, (await items.revision(db, r.revisionId)).contentHash);
      for (const c of await verification.coverage(db)) if (keys.has(c.itemId)) links.push({ from: c.key, relation: 'tested', to: keys.get(c.itemId)!, state: [c.signed ? `test ${c.outcome}` : 'test not signed yet', ...(c.approved ? ['approved as evidence'] : ['not approved as evidence']), ...(c.approved && !c.usable && c.outcome === 'passed' ? ['cannot be used'] : []), ...(c.testedHash === hashes.get(c.itemId) ? [] : ['against another version'])].join(', ') });
      for (const l of await evidence.links(db, { dependentRevisionIds: ids })) links.push({ from: l.dependentKey, relation: 'relies on', to: l.recordKey, state: l.state === 'suspect' ? `needs a check: ${l.reasons.join('; ')}` : 'confirmed by a person', rationale: l.rationale ?? '' });
      return [...new Map(links.map((l) => [JSON.stringify([l.from, l.relation, l.to, l.state, l.rationale]), l])).values()];
    },
  };
};
