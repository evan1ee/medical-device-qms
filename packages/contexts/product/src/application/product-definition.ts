import { ControlledContent, ensure, type ItemService, type Reference, type Tx } from '@qms/kernel';
import { refusedMarkets, tidyMarkets } from '../domain/markets.ts';
import { bomProblems, partProblems, productProblems, tidyBom, type Bom, type Part, type Product } from '../domain/rules.ts';
import { bomLines, boms, parts, products } from '../infrastructure/schema.ts';
import { Batches } from './batches.ts';
import { PartNumbers } from './part-numbers.ts';

const product: Reference = { field: 'productItemId', type: 'product.product', label: 'product' };

export class ProductDefinition {
  readonly products: ControlledContent<Product>;
  readonly parts: ControlledContent<Part>;
  readonly boms: ControlledContent<Bom>;
  /** The company-wide register that Part records take their number from. */
  readonly numbers: PartNumbers;
  readonly batches: Batches;
  constructor(items: ItemService) {
    const ensureContributor = (tx: Tx) => items.ensureContributor(tx);
    this.numbers = new PartNumbers(() => this.parts, ensureContributor); this.batches = new Batches(ensureContributor);
    this.products = new ControlledContent(items, { type: 'product.product', prefix: 'PRD', approvalClass: 'standard', table: products, wording: ['name', 'description'], problems: productProblems, addedLater: ['markets'],
      normalize: (p) => ({ ...p, markets: tidyMarkets(p.markets) }), check: async (_, p) => { const refused = refusedMarkets(p.markets ?? []); ensure(refused.length === 0, refused.join('; '), 'MKT-1'); } });
    this.parts = new ControlledContent(items, { type: 'product.part', prefix: 'PRT', approvalClass: 'standard', table: parts, wording: ['name'], references: [product], problems: partProblems, check: (db, part, revisionId) => this.numbers.checkUse(db, part, revisionId) });
    this.boms = new ControlledContent(items, {
      type: 'product.bom', prefix: 'BOM', approvalClass: 'standard', table: boms, wording: ['name'], references: [product, { field: 'assemblyItemId', type: 'product.part', label: 'assembly' }], problems: bomProblems, normalize: tidyBom,
      rows: { field: 'lines', table: bomLines, references: [{ field: 'partItemId', type: 'product.part', label: 'part' }] },
    });
  }
}
