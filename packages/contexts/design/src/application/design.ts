import { checkFiles, ControlledContent, fileFact, filesById, type Db, type ItemService, type Reference, type TraceService } from '@qms/kernel';
import { DERIVED_FROM, inputProblems, needProblems, outputFiles, outputProblems, tidyOutput, transferProblems, type DesignInput, type DesignOutput, type DesignTransfer, type UserNeed } from '../domain/rules.ts';
import { designInputs, designOutputs, transfers, userNeeds } from '../infrastructure/schema.ts';

const product: Reference = { field: 'productItemId', type: 'product.product', label: 'product' };
const part: Reference = { field: 'partItemId', type: 'product.part', label: 'part' };

export type Requirement = { statement: string; criterion: string; lower: string | null; upper: string | null; unit: string };

export class Design {
  readonly userNeeds: ControlledContent<UserNeed>;
  readonly inputs: ControlledContent<DesignInput>;
  readonly outputs: ControlledContent<DesignOutput>;
  readonly transfers: ControlledContent<DesignTransfer>;
  readonly #requirements: { [type: string]: (db: Db, revisionId: string) => Promise<Requirement> };
  constructor(items: ItemService, trace: TraceService) {
    this.userNeeds = new ControlledContent(items, { type: 'design.user_need', prefix: 'UN', approvalClass: 'standard', table: userNeeds, wording: ['statement', 'source'], references: [product], problems: needProblems });
    this.inputs = new ControlledContent(items, {
      type: 'design.input', prefix: 'DI', approvalClass: 'standard', table: designInputs, wording: ['statement', 'otherSource', 'acceptanceCriterion'], references: [product],
      problems: async (content, db, revisionId) => inputProblems(content, (await trace.links(db, { dependentRevisionIds: [revisionId] })).filter((l) => l.type === DERIVED_FROM).length),
    });
    this.outputs = new ControlledContent(items, {
      type: 'design.output', prefix: 'DO', approvalClass: 'standard', table: designOutputs, wording: ['title', 'documentLocation'], references: [product, part], problems: outputProblems, normalize: tidyOutput, files: outputFiles, addedLater: ['drawing'],
      check: async (db, { drawing }) => { if (drawing) { await checkFiles(db, drawing.fileId ? [drawing.fileId] : [], 'pdf'); await checkFiles(db, drawing.cadFileIds, 'cad'); } },
      facts: async (o, db) => (await filesById(db, outputFiles(o))).map((f) => ({ label: f.kind === 'cad' ? 'CAD file' : 'Drawing file', value: fileFact(f) })),
    });
    this.transfers = new ControlledContent(items, { type: 'design.transfer', prefix: 'DT', approvalClass: 'standard', table: transfers, wording: ['title', 'manufacturingDocuments', 'workInstructions', 'inspection', 'readiness'], references: [product, part], problems: transferProblems });
    this.#requirements = {
      [this.inputs.type]: async (db, id) => { const i = await this.inputs.load(db, id); return { statement: i.statement, criterion: i.acceptanceCriterion, lower: i.lowerLimit, upper: i.upperLimit, unit: i.unit }; },
      [this.userNeeds.type]: async (db, id) => ({ statement: (await this.userNeeds.load(db, id)).statement, criterion: '', lower: null, upper: null, unit: '' }),
    };
  }

  /** What a test must show for one revision, or null if this kind of record is not a requirement. */
  async requirement(db: Db, itemType: string, revisionId: string): Promise<Requirement | null> { return (await this.#requirements[itemType]?.(db, revisionId)) ?? null; }
}
