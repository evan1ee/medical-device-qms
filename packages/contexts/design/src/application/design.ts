import { ControlledContent, type ItemService, type Reference, type TraceService } from '@qms/kernel';
import { DERIVED_FROM, inputProblems, needProblems, outputProblems, type DesignInput, type DesignOutput, type UserNeed } from '../domain/rules.ts';
import { designInputs, designOutputs, userNeeds } from '../infrastructure/schema.ts';

const product: Reference = { field: 'productItemId', type: 'product.product', label: 'product' };
const part: Reference = { field: 'partItemId', type: 'product.part', label: 'part' };

export class Design {
  readonly userNeeds: ControlledContent<UserNeed>;
  readonly inputs: ControlledContent<DesignInput>;
  readonly outputs: ControlledContent<DesignOutput>;
  constructor(items: ItemService, trace: TraceService) {
    this.userNeeds = new ControlledContent(items, { type: 'design.user_need', prefix: 'UN', approvalClass: 'standard', table: userNeeds, references: [product], problems: needProblems });
    this.inputs = new ControlledContent(items, {
      type: 'design.input', prefix: 'DI', approvalClass: 'standard', table: designInputs, references: [product],
      problems: async (content, db, revisionId) => inputProblems(content, (await trace.links(db, { dependentRevisionIds: [revisionId] })).filter((l) => l.type === DERIVED_FROM).length),
    });
    this.outputs = new ControlledContent(items, { type: 'design.output', prefix: 'DO', approvalClass: 'standard', table: designOutputs, references: [product, part], problems: outputProblems });
  }
}
