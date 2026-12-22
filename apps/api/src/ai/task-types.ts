import type { Fields, RecordLink, TaskType } from '@qms/ai-work';
import { PLAN, type ChangeRequests } from '@qms/change';
import type { Design, DesignInput } from '@qms/design';
import type { ControlledFiles, Documents } from '@qms/documents';
import { ensure, found, type Db, type ItemService, type TraceService } from '@qms/kernel';
import type { ProductDefinition } from '@qms/product';
import type { RiskManagement } from '@qms/risk';
import type { Verification } from '@qms/verification';

type InputFields = Omit<DesignInput, 'productItemId'>;
type Reads = TaskType['reads'];
type Contexts = { items: ItemService; trace: TraceService; product: ProductDefinition; design: Design; risk: RiskManagement; verification: Verification; documents: Documents; controlledFiles: ControlledFiles; changes: ChangeRequests };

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
  };
};
const inputFields = (c: Fields): InputFields => ({ statement: c.statement ?? '', otherSource: c.otherSource ?? '', acceptanceCriterion: c.acceptanceCriterion ?? '', lowerLimit: c.lowerLimit ?? null, upperLimit: c.upperLimit ?? null, unit: c.unit ?? '' });

/**
 * Records that a change may also affect, after a person's own first assessment (AIW-5). The agent can only name them.
 * Ratings, conclusions about risk and whether a record is unaffected stay with people.
 */
export const proposeChangeImpacts = ({ items, trace, product, design, risk, verification, documents, controlledFiles, changes }: Contexts): TaskType => {
  const ofFmea = async (db: Db, fmeaItemId: string) => (await risk.fmeas.load(db, found((await items.released(db, fmeaItemId)) ?? (await items.open(db, fmeaItemId)), 'FMEA').id)).productItemId;
  const reads: Reads = {
    ...designReads({ product, design }),
    [changes.plans.content.type]: { name: 'Change Plan', ownText: true, read: async (db, id) => { const { goal, risk, tests } = await changes.plans.content.load(db, id); return { productItemId: null, content: { goal, risk, tests } }; } },
    [product.parts.type]: { name: 'Part', read: async (db, id) => { const { productItemId, partNumber, name } = await product.parts.load(db, id); return { productItemId, content: { partNumber, name } }; } },
    [design.outputs.type]: { name: 'Design output', read: async (db, id) => { const { productItemId, title, documentNumber, documentRevision } = await design.outputs.load(db, id); return { productItemId, content: { title, documentNumber, documentRevision } }; } },
    [risk.plans.type]: { name: 'Risk Plan', read: async (db, id) => { const { productItemId, scope, reviewNeeds } = await risk.plans.load(db, id); return { productItemId, content: { scope, reviewNeeds } }; } },
    [risk.hazards.type]: { name: 'Hazard', read: async (db, id) => { const { productItemId, name, description, applicability, rationale } = await risk.hazards.load(db, id); return { productItemId, content: { name, description, applicability, rationale } }; } },
    [risk.fmeas.type]: { name: 'FMEA', read: async (db, id) => { const { productItemId, name, type, scope } = await risk.fmeas.load(db, id); return { productItemId, content: { name, type, scope } }; } },
    [risk.lines.type]: { name: 'FMEA line', read: async (db, id) => { const { fmeaItemId, functionOrStep, triggerType, trigger, cause, hazardousSituation, harm, classification } = await risk.lines.load(db, id); return { productItemId: await ofFmea(db, fmeaItemId), content: { functionOrStep, triggerType, trigger, cause, hazardousSituation, harm, classification } }; } },
    [risk.controls.type]: { name: 'Risk control', read: async (db, id) => { const { productItemId, description, type, newHazardsAssessment } = await risk.controls.load(db, id); return { productItemId, content: { description, type, newHazardsAssessment } }; } },
    [risk.conclusions.type]: { name: 'Control conclusion', read: async (db, id) => { const { aspect, rationale } = await risk.conclusions.load(db, id); return { productItemId: null, content: { aspect, rationale } }; } },
    [risk.evaluations.type]: { name: 'Overall evaluation', read: async (db, id) => { const { productItemId, rationale } = await risk.evaluations.load(db, id); return { productItemId, content: { rationale } }; } },
    [verification.protocols.type]: { name: 'Protocol', read: async (db, id) => { const { productItemId, title, purpose, method } = await verification.protocols.load(db, id); return { productItemId, content: { title, purpose, method } }; } },
    [documents.documents.type]: { name: 'Document', read: async (db, id) => { const { productItemId, title, existingNumber } = await documents.documents.load(db, id); return { productItemId, content: { title, existingNumber } }; } },
    [controlledFiles.files.type]: { name: 'Controlled file', read: async (db, id) => { const { productItemId, title, source, issuer, existingNumber, issuedRevision } = await controlledFiles.files.load(db, id); return { productItemId, content: { title, source, issuer, existingNumber, issuedRevision } }; } },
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
  };
};
