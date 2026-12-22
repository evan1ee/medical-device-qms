import { ControlledContent, type ItemService } from '@qms/kernel';
import { partProblems, productProblems, type Part, type Product } from '../domain/rules.ts';
import { parts, products } from '../infrastructure/schema.ts';

export class ProductDefinition {
  readonly products: ControlledContent<Product>;
  readonly parts: ControlledContent<Part>;
  constructor(items: ItemService) {
    this.products = new ControlledContent(items, { type: 'product.product', prefix: 'PRD', approvalClass: 'standard', table: products, wording: ['name', 'description'], problems: productProblems });
    this.parts = new ControlledContent(items, { type: 'product.part', prefix: 'PRT', approvalClass: 'standard', table: parts, wording: ['name'], references: [{ field: 'productItemId', type: 'product.product', label: 'product' }], problems: partProblems });
  }
}
