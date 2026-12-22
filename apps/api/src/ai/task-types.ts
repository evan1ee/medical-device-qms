import type { Fields, TaskType } from '@qms/ai-work';
import type { Design, DesignInput } from '@qms/design';
import type { ProductDefinition } from '@qms/product';
import type { RiskManagement } from '@qms/risk';

type InputFields = Omit<DesignInput, 'productItemId'>;

/** Design inputs from an engineer's notes, user needs and risk controls. Suggestions become drafts through the same use cases as typed ones. */
export const draftDesignInputs = ({ product, design, risk }: { product: ProductDefinition; design: Design; risk: RiskManagement }): TaskType => ({
  type: 'draft_design_inputs', productType: product.products.type, writes: design.inputs.type,
  reads: {
    [product.products.type]: { name: 'Product', read: async (db, id) => { const { name, description } = await product.products.load(db, id); return { productItemId: null, content: { name, description } }; } },
    [design.userNeeds.type]: { name: 'User need', read: async (db, id) => { const { productItemId, statement, source } = await design.userNeeds.load(db, id); return { productItemId, content: { statement, source } }; } },
    // Its assessment of new hazards stays out, because this task does not need it.
    [risk.controls.type]: { name: 'Risk control', read: async (db, id) => { const { productItemId, description, type } = await risk.controls.load(db, id); return { productItemId, content: { description, type } }; } },
    [design.inputs.type]: { name: 'Design input', read: async (db, id) => { const { productItemId, ...content } = await design.inputs.load(db, id); return { productItemId, content }; } },
  },
  create: (tx, productItemId, content) => design.inputs.create(tx, { productItemId, ...inputFields(content) }),
  edit: async (tx, revisionId, content, basedOn, reason) => { const { productItemId } = await design.inputs.load(tx.db, revisionId); await design.inputs.edit(tx, revisionId, { productItemId, ...inputFields(content) }, basedOn, reason); },
});
const inputFields = (c: Fields): InputFields => ({ statement: c.statement ?? '', otherSource: c.otherSource ?? '', acceptanceCriterion: c.acceptanceCriterion ?? '', lowerLimit: c.lowerLimit ?? null, upperLimit: c.upperLimit ?? null, unit: c.unit ?? '' });
