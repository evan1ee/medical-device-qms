import { randomUUID } from 'node:crypto';
import { checkFiles, ControlledContent, ensure, findByNumber, revisionLabel, type Actor, type Db, type EvidenceFiles, type ItemService, type Tx, type UnitOfWork } from '@qms/kernel';
import { allPictures, allRecords, documentProblems, outline, type Document, type DocumentText } from '../domain/document.ts';
import { maxPixels, readPicture, type PictureInfo } from '../domain/picture.ts';
import { placesOf, templateProblems, type Template, type TemplateBlock } from '../domain/template.ts';
import { isEmpty } from '../domain/text.ts';
import { documents, templates } from '../infrastructure/schema.ts';

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> & { id: string | null } : never;
/** New parts of a template have no identifier yet. */
export type TemplateInput = Omit<Template, 'blocks'> & { blocks: WithoutId<TemplateBlock>[] };
export type DocumentInput = Omit<Document, 'texts'> & { texts: Omit<DocumentText, 'label'>[] };

const withIds = (t: TemplateInput): Template => ({ ...t, blocks: t.blocks.map((b) => ({ ...b, id: b.id ?? randomUUID() })) });

/** Templates and the documents written with them (ADR-021). */
export class Documents {
  readonly templates: ControlledContent<Template>;
  readonly documents: ControlledContent<Document>;
  readonly #items: ItemService;
  readonly #uow: UnitOfWork;
  readonly #files: Pick<EvidenceFiles, 'download'>;

  constructor({ items, uow, files }: { items: ItemService; uow: UnitOfWork; files: Pick<EvidenceFiles, 'download'> }) {
    this.#items = items; this.#uow = uow; this.#files = files;
    this.templates = new ControlledContent<Template>(items, { type: 'documents.template', prefix: 'TPL', approvalClass: 'settings', table: templates, problems: templateProblems });
    this.documents = new ControlledContent<Document>(items, {
      type: 'documents.document', prefix: 'DOC', approvalClass: 'standard', table: documents, references: [{ field: 'productItemId', type: 'product.product', label: 'product' }], files: allPictures,
      problems: async (d, db) => {
        const { newest, name } = await this.#templateOf(db, d.templateRevisionId);
        return [
          ...documentProblems(d, await this.templates.load(db, d.templateRevisionId)),
          ...(newest?.id === d.templateRevisionId ? [] : [newest ? `its template ${name} was replaced by revision ${revisionLabel(newest.number)}; take that over first` : `its template ${name} is not in force`]),
          // REL-4 needs the pinned records and the frozen PDF, which come with the next part of Step 3.
          'documents cannot be released yet, because the system cannot make their PDF',
        ];
      },
      facts: async (d, db) => [{ label: 'Template', value: (await this.#templateOf(db, d.templateRevisionId)).name }],
    });
  }

  createTemplate(tx: Tx, t: TemplateInput) { this.#checkIds(t); return this.templates.create(tx, withIds(t)); }
  editTemplate(tx: Tx, revisionId: string, t: TemplateInput, basedOn: string, reason?: string) { this.#checkIds(t); return this.templates.edit(tx, revisionId, withIds(t), basedOn, reason); }

  /** Takes the actor instead of a transaction, because pictures are read from file storage before one starts. */
  async create(actor: Actor, input: DocumentInput) {
    await this.#checkPictures(allPictures(input));
    return this.#uow.run(actor, async (tx) => {
      ensure((await this.#templateOf(tx.db, input.templateRevisionId)).newest?.id === input.templateRevisionId, 'a new document needs the released revision of a template');
      return this.documents.create(tx, await this.#content(tx.db, input, []));
    });
  }
  async edit(actor: Actor, revisionId: string, input: DocumentInput, basedOn: string, reason?: string): Promise<void> {
    const known = new Set(allPictures(await this.#uow.read((db) => this.documents.load(db, revisionId))));
    await this.#checkPictures(allPictures(input).filter((id) => !known.has(id))); // A stored file never changes, so one check is enough.
    await this.#uow.run(actor, async (tx) => {
      const before = await this.documents.load(tx.db, revisionId);
      if (input.templateRevisionId !== before.templateRevisionId) ensure((await this.#templateOf(tx.db, before.templateRevisionId)).newest?.id === input.templateRevisionId, 'a document stays with its template and can only take over its released revision');
      await this.documents.edit(tx, revisionId, await this.#content(tx.db, input, before.texts), basedOn, reason);
    });
  }

  /** One revision as it reads, with its places for text and a newer revision of its template, if there is one. */
  async outline(db: Db, revisionId: string) {
    const doc = await this.documents.load(db, revisionId), { newest, name } = await this.#templateOf(db, doc.templateRevisionId);
    return {
      template: { revisionId: doc.templateRevisionId, name }, newer: newest && newest.id !== doc.templateRevisionId ? { revisionId: newest.id, label: revisionLabel(newest.number) } : null,
      ...outline(doc, await this.templates.load(db, doc.templateRevisionId)),
    };
  }
  /** A stored file for display inside a document. Everything that is not a complete picture is refused. */
  async picture(fileId: string): Promise<{ info: PictureInfo; bytes: Uint8Array }> {
    const { file, bytes } = await this.#files.download(fileId), info = readPicture(bytes);
    ensure(info, `${file.key} is not a complete PNG or JPG picture`);
    ensure(info.width * info.height <= maxPixels, `${file.key} has more than ${maxPixels / 1e6} megapixels; upload a smaller version`);
    return { info, bytes };
  }

  async #checkPictures(fileIds: string[]): Promise<void> { for (const id of fileIds) await this.picture(id); }
  #checkIds({ blocks }: TemplateInput): void { const ids = blocks.flatMap((b) => b.id ?? []); ensure(new Set(ids).size === ids.length, 'two parts of the template have the same identifier'); }
  /** Checks what the texts refer to and names each text after its place. Empty texts are left out. */
  async #content(db: Db, input: DocumentInput, before: DocumentText[]): Promise<Document> {
    const places = placesOf(await this.templates.load(db, input.templateRevisionId)), written = input.texts.filter((t) => !isEmpty(t.content));
    ensure(new Set(input.texts.map((t) => t.blockId)).size === input.texts.length, 'two texts are meant for the same place');
    const texts = written.map((t) => {
      const label = places.find((p) => p.id === t.blockId)?.label ?? before.find((b) => b.blockId === t.blockId)?.label;
      ensure(label !== undefined, 'the template has no such place for text');
      return { ...t, label };
    });
    for (const key of allRecords({ texts })) ensure(await findByNumber(db, key), `there is no record ${key}`);
    await checkFiles(db, allPictures({ texts }));
    return { ...input, texts };
  }
  async #templateOf(db: Db, revisionId: string) {
    const revision = await this.#items.revision(db, revisionId), item = await this.#items.item(db, revision.itemId);
    ensure(item.type === this.templates.type, 'that is not a template');
    return { name: `${item.key}, revision ${revisionLabel(revision.number)}`, newest: await this.#items.released(db, item.id) };
  }
}
