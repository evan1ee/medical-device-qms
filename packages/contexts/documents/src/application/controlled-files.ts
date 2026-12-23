import { checkFiles, ControlledContent, fileFact, filesById, type Db, type ItemService } from '@qms/kernel';
import { controlledFileProblems, isExpired, type ControlledFile } from '../domain/controlled-file.ts';
import { controlledFiles } from '../infrastructure/schema.ts';

const today = () => new Date().toISOString().slice(0, 10);

export class ControlledFiles {
  readonly files: ControlledContent<ControlledFile>;
  constructor(items: ItemService) {
    this.files = new ControlledContent<ControlledFile>(items, {
      type: 'documents.controlled_file', prefix: 'CF', approvalClass: 'standard', table: controlledFiles, wording: ['title', 'issuer'], references: [{ field: 'productItemId', type: 'product.product', label: 'product' }],
      problems: controlledFileProblems, files: (f) => (f.fileId ? [f.fileId] : []), check: (db, f) => checkFiles(db, f.fileId ? [f.fileId] : []),
      // DOC-7: a file about risks needs the Risk Owner on every path, as the Risk Plan does.
      shownClasses: async (db, revisionId) => ((await this.files.load(db, revisionId)).concernsRisk ? ['risk_plan'] : []),
      facts: async (f, db) => [...(await filesById(db, f.fileId ? [f.fileId] : [])).map((x) => ({ label: 'Stored file', value: fileFact(x) })), ...(isExpired(f, today()) ? [{ label: 'Expired', value: `It was valid until ${f.validUntil}` }] : [])],
    });
  }
  /** Released files whose last valid day has passed. They block nothing (ADR-021, decision 15). */
  async expired(db: Db): Promise<{ itemId: string; key: string; label: string; title: string; validUntil: string; openLabel: string | null }[]> {
    return (await this.files.list(db)).flatMap(({ item, released, open }) => {
      const f = released?.content as ControlledFile | undefined;
      return released && f && isExpired(f, today()) ? [{ itemId: item.id, key: item.key, label: released.label, title: f.title, validUntil: f.validUntil!, openLabel: open?.label ?? null }] : [];
    });
  }
}
