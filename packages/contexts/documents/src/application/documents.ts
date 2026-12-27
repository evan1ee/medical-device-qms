import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { checkFiles, contentHash, ControlledContent, DomainError, ensure, isTestInstallation, filesById, findByNumber, found, releasesOf, revisionLabel, sha256Of, type Actor, type ApprovalClass, type Db, type DocumentTable, type EvidenceFiles, type FileStore, type ItemService, type PackageService, type RecordService, type ShownRevision, type Tx, userId, type UnitOfWork } from '@qms/kernel';
import { changesBetween, stateOf, type Change, type ShownState } from '../domain/changes.ts';
import { allPictures, allRecords, documentProblems, outline, type Document, type DocumentText } from '../domain/document.ts';
import { documentPage, signaturePage, type Page } from '../domain/layout.ts';
import { maxPixels, readPicture, withoutPrivateDetails, type PictureInfo } from '../domain/picture.ts';
import type { ShownData } from '../domain/shown.ts';
import { placesOf, tablesOf, templateProblems, type Template, type TemplateBlock } from '../domain/template.ts';
import { isEmpty } from '../domain/text.ts';
import { documents, frozenDocuments, pinnedRevisions, templates, updateDecisions } from '../infrastructure/schema.ts';

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> & { id: string | null } : never;
/** New parts of a template have no identifier yet. */
export type TemplateInput = Omit<Template, 'blocks'> & { blocks: WithoutId<TemplateBlock>[] };
export type DocumentInput = Omit<Document, 'texts'> & { texts: Omit<DocumentText, 'label'>[] };

const withIds = (t: TemplateInput): Template => ({ ...t, blocks: t.blocks.map((b) => ({ ...b, id: b.id ?? randomUUID() })) });

export interface PdfPrinter { print(page: Page): Promise<Uint8Array> }
type Frozen = typeof frozenDocuments.$inferSelect;
type Live = { shown: ShownData; pins: ShownRevision[]; problems: string[]; hash: string };
type Prepared = Pick<Frozen, 'id' | 'sha256' | 'size' | 'shownHash'> & { contentHash: string };
/** Rows already read in the same transaction, so that several documents of a product need them only once. */
type KnownRows = Map<string, Awaited<ReturnType<DocumentTable['rows']>>>;
type Pdf = { name: string; bytes: Uint8Array };
type Dependencies = {
  items: ItemService; records: RecordService; packages: PackageService; uow: UnitOfWork; files: Pick<EvidenceFiles, 'download'>; tables: DocumentTable[];
  productName: (db: Db, revisionId: string) => Promise<string>; /** Name and address, for the first page. */ company?: (db: Db) => Promise<string>; store: FileStore | undefined; printer: PdfPrinter | undefined;
};
/** Together, the pictures of a document stay small enough to print, send and open. */
export const maxPictureBytes = 50_000_000;
const minute = (at: Date) => at.toISOString().slice(0, 16).replace('T', ' ');

export const frozenFiles = async (db: Db) => (await db.select({ id: frozenDocuments.id, sha256: frozenDocuments.sha256 }).from(frozenDocuments)).map((f) => ({ ...f, key: `PDF ${f.id}` }));

/** Templates and the documents written with them (ADR-021, ADR-022). */
export class Documents {
  readonly templates: ControlledContent<Template>;
  readonly documents: ControlledContent<Document>;
  readonly #items: ItemService;
  readonly #uow: UnitOfWork;
  readonly #d: Dependencies;

  constructor(d: Dependencies) {
    const { items, uow } = d;
    this.#d = d; this.#items = items; this.#uow = uow;
    this.templates = new ControlledContent<Template>(items, { type: 'documents.template', prefix: 'TPL', approvalClass: 'settings', table: templates, problems: templateProblems });
    this.documents = new ControlledContent<Document>(items, {
      type: 'documents.document', prefix: 'DOC', approvalClass: 'standard', table: documents, wording: ['title', 'texts'], references: [{ field: 'productItemId', type: 'product.product', label: 'product' }], files: allPictures,
      problems: async (d, db, revisionId) => {
        const { newest, name } = await this.#templateOf(db, d.templateRevisionId);
        return [
          ...documentProblems(d, await this.templates.load(db, d.templateRevisionId)),
          ...(newest?.id === d.templateRevisionId ? [] : [newest ? `its template ${name} was replaced by revision ${revisionLabel(newest.number)}; take that over first` : `its template ${name} is not in force`]),
          ...(await this.#shownProblems(db, revisionId)),
        ];
      },
      facts: async (d, db, revisionId) => {
        const pdf = await this.#frozen(db, revisionId);
        return [{ label: 'Template', value: (await this.#templateOf(db, d.templateRevisionId)).name }, ...(pdf ? [{ label: 'SHA-256 of the PDF', value: pdf.sha256 }] : [])];
      },
      affectedBy: { relation: 'shows', items: (db, itemId) => this.#showing(db, itemId) },
      shownClasses: async (db, revisionId): Promise<ApprovalClass[]> => tablesOf(await this.#templateFor(db, revisionId)).map((b) => this.#table(b.table).approvalClass),
      showing: {
        prepare: (packageId, revisionId) => this.#prepare(packageId, revisionId),
        shownDataChanged: async (db, previousId, revisionId) => {
          const before = found(await this.#frozen(db, previousId), 'PDF').shown, after = (await this.#live(db, revisionId, await this.#packageOf(db, revisionId))).shown;
          return changesBetween(stateOf(before), stateOf(after)).length ? ['records it shows changed'] : [];
        },
        freeze: (tx, packageId, revisionId, prepared) => this.#freeze(tx, packageId, revisionId, prepared as Prepared | undefined),
        frozen: async (db, revisionId) => {
          const f = await this.#frozen(db, revisionId);
          return f && { pdfSha256: f.sha256, shownHash: f.shownHash, pins: (await db.select({ id: pinnedRevisions.revisionId }).from(pinnedRevisions).where(eq(pinnedRevisions.frozenId, f.id))).map((p) => p.id).sort() };
        },
      },
    });
  }

  createTemplate(tx: Tx, t: TemplateInput) { this.#checkParts(t); return this.templates.create(tx, withIds(t)); }
  editTemplate(tx: Tx, revisionId: string, t: TemplateInput, basedOn: string, reason?: string) { this.#checkParts(t); return this.templates.edit(tx, revisionId, withIds(t), basedOn, reason); }

  /** Takes the actor instead of a transaction, because pictures are read from file storage before one starts. */
  async create(actor: Actor, input: DocumentInput) {
    await this.#uow.read((db) => this.#items.ensureContributor({ db, actor }));
    await this.#checkPictures(allPictures(input));
    return this.#uow.run(actor, (tx) => this.createIn(tx, input, true));
  }
  async edit(actor: Actor, revisionId: string, input: DocumentInput, basedOn: string, reason?: string): Promise<void> {
    const known = new Set(allPictures(await this.#uow.read(async (db) => { await this.#items.ensureContributor({ db, actor }); return this.documents.load(db, revisionId); })));
    await this.#checkPictures(allPictures(input).filter((id) => !known.has(id))); // A stored file never changes, so one check is enough.
    await this.#uow.run(actor, (tx) => this.editIn(tx, revisionId, input, basedOn, reason, true));
  }
  /** Transactional variant used when accepting prepared documents; checks pictures unless already checked before the transaction. */
  async createIn(tx: Tx, input: DocumentInput, picturesChecked = false) {
    await this.#items.ensureContributor(tx);
    if (!picturesChecked) await this.#checkPictures(allPictures(input));
    ensure((await this.#templateOf(tx.db, input.templateRevisionId)).newest?.id === input.templateRevisionId, 'a new document needs the released revision of a template');
    return this.documents.create(tx, await this.#content(tx.db, input, []));
  }
  async editIn(tx: Tx, revisionId: string, input: DocumentInput, basedOn: string, reason?: string, picturesChecked = false): Promise<void> {
    await this.#items.ensureContributor(tx);
    const before = await this.documents.load(tx.db, revisionId);
    if (!picturesChecked) {
      const known = new Set(allPictures(before));
      await this.#checkPictures(allPictures(input).filter((id) => !known.has(id)));
    }
    if (input.templateRevisionId !== before.templateRevisionId) ensure((await this.#templateOf(tx.db, before.templateRevisionId)).newest?.id === input.templateRevisionId, 'a document stays with its template and can only take over its released revision');
    await this.documents.edit(tx, revisionId, await this.#content(tx.db, input, before.texts), basedOn, reason);
  }

  /** One revision as it reads, with its places for text and a newer revision of its template, if there is one. */
  async outline(db: Db, revisionId: string) {
    const doc = await this.documents.load(db, revisionId), { newest, name } = await this.#templateOf(db, doc.templateRevisionId), frozen = await this.#frozen(db, revisionId);
    const shown = frozen?.shown ?? (await this.#live(db, revisionId, await this.#packageOf(db, revisionId))).shown;
    return {
      frozen: frozen && { packageId: frozen.packageId, sha256: frozen.sha256 },
      template: { revisionId: doc.templateRevisionId, name }, newer: newest && newest.id !== doc.templateRevisionId ? { revisionId: newest.id, label: revisionLabel(newest.number) } : null,
      ...outline(doc, await this.templates.load(db, doc.templateRevisionId), shown.tables),
    };
  }
  async picture(fileId: string): Promise<{ info: PictureInfo; bytes: Uint8Array }> {
    const { file, bytes } = await this.#d.files.download(fileId), info = readPicture(bytes);
    ensure(info, `${file.key} is not a complete PNG or JPG picture`);
    ensure(info.width * info.height <= maxPixels, `${file.key} has more than ${maxPixels / 1e6} megapixels; upload a smaller version`);
    return { info, bytes };
  }

  async #checkPictures(fileIds: string[]): Promise<void> { for (const id of fileIds) await this.picture(id); }
  #checkParts({ blocks }: TemplateInput): void {
    const ids = blocks.flatMap((b) => b.id ?? []);
    ensure(new Set(ids).size === ids.length, 'two parts of the template have the same identifier');
    for (const b of blocks) if (b.type === 'table') this.#table(b.table);
  }
  #table(id: string): DocumentTable { const table = this.#d.tables.find((t) => t.id === id); ensure(table, `there is no table ${id}`); return table; }
  async #templateFor(db: Db, revisionId: string): Promise<Template> { return this.templates.load(db, (await this.documents.load(db, revisionId)).templateRevisionId); }
  async #packageOf(db: Db, revisionId: string): Promise<string | null> { return (await this.#items.item(db, (await this.#items.revision(db, revisionId)).itemId)).heldByPackageId; }

  tables(): { id: string; name: string }[] { return this.#d.tables.map(({ id, name }) => ({ id, name })); }
  /** What the document shows once its package is released, and every exact revision this comes from. */
  async #live(db: Db, revisionId: string, packageId: string | null, { releasedOnly = false, known = new Map() }: { releasedOnly?: boolean; known?: KnownRows | undefined } = {}): Promise<Live> {
    const doc = await this.documents.load(db, revisionId), revision = await this.#items.revision(db, revisionId), pins = new Map<string, ShownRevision>(), problems = new Set<string>();
    const pin = (s: ShownRevision) => { pins.set(s.revisionId, s); if (!s.inForce) problems.add(`${s.key} is neither released nor in this package`); };
    const product = await this.#items.shownWith(db, doc.productItemId, packageId), shown: ShownData = { product: '', tables: {}, names: {}, history: [] };
    if (product) { pin(product); shown.product = `${product.key} ${await this.#d.productName(db, product.revisionId)}, revision ${product.label}`; }
    for (const b of tablesOf(await this.templates.load(db, doc.templateRevisionId))) {
      const { name, wide, columns, whenEmpty, rows } = this.#table(b.table), of = `${b.table} ${doc.productItemId} ${packageId}`, found = known.get(of) ?? await rows(db, { productItemId: doc.productItemId, packageId });
      known.set(of, found);
      const all = releasedOnly ? found.filter((r) => r.shows.every((s) => s.inForce)) : found;
      if (all.length === 0 && whenEmpty) problems.add(whenEmpty);
      for (const r of all) { r.shows.forEach(pin); r.problems?.forEach((p) => problems.add(p)); }
      shown.tables[b.id] = { name, wide, columns, rows: all.map((r) => r.cells) };
    }
    for (const key of allRecords(doc)) {
      const named = await findByNumber(db, key);
      if (named?.kind === 'item') {
        const s = await this.#items.shownWith(db, named.id, packageId);
        if (s && (s.inForce || !releasedOnly)) { pin(s); shown.names[key] = `revision ${s.label}`; } else problems.add(`the text names ${key}, which is no longer in force`);
      } else if (named) {
        const version = (await this.#d.records.record(db, named.id)).cancelledAt ? undefined : await this.#d.records.lastComplete(db, named.id);
        if (version) shown.names[key] = `version ${version.number}`; else problems.add(`the text names ${key}, which is not signed`);
      }
    }
    for (const r of await releasesOf(db, revision.itemId)) if (r.number < revision.number) shown.history.push({ revision: revisionLabel(r.number), package: r.packageNumber, title: r.title, changeRequest: r.changeRequestRef ?? '', released: minute(r.releasedAt!).slice(0, 10) });
    if (packageId) { const p = await this.#d.packages.package(db, packageId); shown.history.push({ revision: revisionLabel(revision.number), package: p.number, title: p.title, changeRequest: p.changeRequestRef ?? '', released: '' }); }
    return { shown, pins: [...pins.values()], problems: [...problems], hash: contentHash({ shown, pins: [...pins.keys()].sort() }) };
  }
  /** Documents whose current revision was made with any revision of this record. */
  async #showing(db: Db, itemId: string): Promise<string[]> {
    const ids = (await this.#items.history(db, itemId)).revisions.map((r) => r.id);
    const rows = ids.length ? await db.selectDistinct({ id: frozenDocuments.revisionId }).from(pinnedRevisions).innerJoin(frozenDocuments, eq(frozenDocuments.id, pinnedRevisions.frozenId)).where(inArray(pinnedRevisions.revisionId, ids)) : [], found: string[] = [];
    for (const { id } of rows) { const r = await this.#items.revision(db, id); if (['draft', 'in_review', 'released'].includes(r.status)) found.push(r.itemId); }
    return found;
  }
  async #shownProblems(db: Db, revisionId: string): Promise<string[]> {
    const { problems, hash } = await this.#live(db, revisionId, await this.#packageOf(db, revisionId));
    if ((await this.#items.revision(db, revisionId)).status !== 'in_review') return problems;
    return (await this.#frozen(db, revisionId))?.shownHash === hash ? problems : [...problems, 'records it shows changed after its PDF was made; return the package and submit it again (REL-4)'];
  }

  // --- Outdated documents (ADR-021, decision 8) ---
  /** What a reader would find today. Records that were never released do not count yet. */
  async #today(db: Db, revisionId: string, known?: KnownRows): Promise<ShownState> { return stateOf((await this.#live(db, revisionId, null, { releasedOnly: true, known })).shown); }
  async #updates(db: Db, revisionId: string, known?: KnownRows) {
    const frozen = found(await this.#frozen(db, revisionId), 'PDF'), today = await this.#today(db, revisionId, known), changes: Change[] = changesBetween(stateOf(frozen.shown), today);
    const decisions = await db.select().from(updateDecisions).where(eq(updateDecisions.revisionId, revisionId)).orderBy(desc(updateDecisions.decidedAt)), last = decisions[0];
    return { today, changes, decisions, outdated: changes.length > 0 && !(last && changesBetween(last.state, today).length === 0) };
  }
  /** How a released document differs from the records of today, and what was decided about it. `basedOn` identifies what the person sees. */
  async updates(db: Db, revisionId: string) {
    ensure((await this.#items.revision(db, revisionId)).status === 'released', 'only a released document can be outdated');
    const { today, decisions, ...rest } = await this.#updates(db, revisionId);
    return { ...rest, basedOn: contentHash(today), decisions: decisions.map(({ id, reason, decidedBy, decidedAt }) => ({ id, reason, decidedBy, decidedAt })) };
  }
  /** Released documents whose data changed and that nobody has dealt with (DOC-5). */
  async outdated(db: Db): Promise<{ itemId: string; revisionId: string; key: string; label: string; title: string; changes: number; openLabel: string | null }[]> {
    const known: KnownRows = new Map(), all = [];
    for (const { item, released, open } of await this.documents.list(db)) {
      if (!released) continue;
      const { outdated, changes } = await this.#updates(db, released.id, known);
      if (outdated) all.push({ itemId: item.id, revisionId: released.id, key: item.key, label: released.label, title: (released.content as unknown as Document).title, changes: changes.length, openLabel: open?.label ?? null });
    }
    return all;
  }
  /** Any author can decide this, as for a changed link. It covers only the data the person saw; a later change marks the document again (DOC-6). */
  async noUpdateNeeded(tx: Tx, revisionId: string, { basedOn, reason }: { basedOn: string; reason: string }): Promise<void> {
    await this.#items.ensureContributor(tx);
    const decidedBy = userId(tx), revision = await this.#items.revision(tx.db, revisionId);
    ensure(reason.trim(), 'a reason is required', 'DOC-6');
    ensure(revision.status === 'released', 'only a released document can be outdated');
    const { today, outdated, changes } = await this.#updates(tx.db, revisionId);
    ensure(contentHash(today) === basedOn, 'the records changed again after you opened this page; read the changes again', 'DOC-6');
    ensure(outdated, 'this document is not outdated');
    await tx.db.insert(updateDecisions).values({ id: randomUUID(), revisionId, state: today, reason, decidedBy });
    await tx.audit({ action: 'no update needed', objectType: 'item', objectId: revision.itemId, after: { revisionId, stateHash: basedOn, changes }, reason });
  }

  // --- PDFs (ADR-022) ---
  async #prepare(packageId: string, revisionId: string): Promise<Prepared> {
    const { store } = this.#d;
    if (!store) throw new DomainError('file storage is not set up on this system, so no PDF can be kept');
    const { hash, contentHash: content, bytes } = await this.#print(revisionId, packageId), id = randomUUID();
    await store.put(id, bytes); // Stored first: if submitting fails, an unused file remains, but never a document without its PDF.
    return { id, sha256: sha256Of(bytes), size: bytes.length, shownHash: hash, contentHash: content };
  }
  /** REL-4: pins exactly what is on the PDF. If anything changed while the PDF was made, nothing is submitted. */
  async #freeze(tx: Tx, packageId: string, revisionId: string, prepared: Prepared | undefined): Promise<void> {
    ensure(prepared, 'the PDF of a document must be made before its package is submitted', 'REL-4');
    const revision = await this.#items.revision(tx.db, revisionId), live = await this.#live(tx.db, revisionId, packageId), { contentHash: content, ...file } = prepared;
    ensure(revision.contentHash === content && live.hash === prepared.shownHash, 'something changed while the PDF was being made; submit the package again', 'REL-4');
    await tx.db.insert(frozenDocuments).values({ ...file, revisionId, packageId, shown: live.shown });
    if (live.pins.length) await tx.db.insert(pinnedRevisions).values(live.pins.map((p) => ({ frozenId: file.id, revisionId: p.revisionId })));
    await tx.audit({ action: 'PDF made for approval', objectType: 'item', objectId: revision.itemId, after: { revisionId, packageId, fileId: file.id, sha256: file.sha256, shownHash: file.shownHash, pins: live.pins.map((p) => p.revisionId).sort() } });
  }
  async #print(revisionId: string, packageId: string | null): Promise<{ hash: string; contentHash: string; name: string; bytes: Uint8Array }> {
    const { page, pictures, ...rest } = await this.#uow.read(async (db) => {
      const doc = await this.documents.load(db, revisionId), revision = await this.#items.revision(db, revisionId), { key } = await this.#items.item(db, revision.itemId), { shown, hash } = await this.#live(db, revisionId, packageId ?? await this.#packageOf(db, revisionId));
      const number = packageId ? (await this.#d.packages.package(db, packageId)).number : null, label = revisionLabel(revision.number), { name: template } = await this.#templateOf(db, doc.templateRevisionId), read = outline(doc, await this.templates.load(db, doc.templateRevisionId), shown.tables), test = await isTestInstallation(db), company = (await this.#d.company?.(db)) ?? '';
      return { hash, contentHash: revision.contentHash, name: `${key} revision ${label}${packageId ? '' : ' DRAFT'}.pdf`, pictures: allPictures(doc), page: (sources: Map<string, string>) => documentPage({ key, revision: label, title: doc.title, existingNumber: doc.existingNumber, template, company, package: number, test, outline: read, shown }, sources) };
    });
    const sources = new Map<string, string>();
    for (const id of pictures) { const { info, bytes } = await this.picture(id); sources.set(id, `data:${info.type};base64,${Buffer.from(withoutPrivateDetails(bytes)).toString('base64')}`); }
    return { ...rest, bytes: await this.#toPdf(page(sources)) };
  }
  async #toPdf(page: Page): Promise<Uint8Array> { ensure(this.#d.printer, 'making PDFs is not set up on this system'); return this.#d.printer.print(page); }
  /** What was fixed for this revision. Null for a draft, even if it was in review before. */
  async #frozen(db: Db, revisionId: string, packageId?: string): Promise<Frozen | null> {
    if (!packageId && ['draft', 'discarded'].includes((await this.#items.revision(db, revisionId)).status)) return null;
    const [row] = await db.select().from(frozenDocuments).where(and(eq(frozenDocuments.revisionId, revisionId), ...(packageId ? [eq(frozenDocuments.packageId, packageId)] : []))).orderBy(desc(frozenDocuments.madeAt)).limit(1);
    return row ?? null;
  }
  async #stored(work: (db: Db) => Promise<Frozen>): Promise<Pdf> {
    const { file, name } = await this.#uow.read(async (db) => { const file = await work(db), r = await this.#items.revision(db, file.revisionId); return { file, name: `${(await this.#items.item(db, r.itemId)).key} revision ${revisionLabel(r.number)}` }; });
    ensure(this.#d.store, 'file storage is not set up on this system');
    const bytes = await this.#d.store.get(file.id);
    if (sha256Of(bytes) !== file.sha256) throw new DomainError(`the PDF of ${name} no longer matches its recorded hash; tell the quality lead`);
    return { name: `${name}.pdf`, bytes };
  }

  /** A copy of a draft to read or discuss. It is never kept. */
  async draftPdf(revisionId: string): Promise<Pdf> {
    const { status } = await this.#uow.read((db) => this.#items.revision(db, revisionId));
    ensure(status === 'draft', 'only a draft has a draft copy');
    return this.#print(revisionId, null);
  }
  /** Released PDFs, including superseded and withdrawn ones (REL-6). One that waits for signatures has its final form, so it is opened only from its package. */
  async pdf(revisionId: string): Promise<Pdf> { return this.#stored((db) => this.#releasedFile(db, revisionId)); }
  async packagePdf(packageId: string, revisionId: string): Promise<Pdf> { return this.#stored(async (db) => found(await this.#frozen(db, revisionId, packageId), 'PDF')); }
  async #releasedFile(db: Db, revisionId: string): Promise<Frozen> {
    ensure((await this.#items.revision(db, revisionId)).releasedAt, 'this revision was not released; its PDF can be opened only from its package');
    return found(await this.#frozen(db, revisionId), 'PDF');
  }
  /** Who signed a released package, when it was released, and the hashes of what they signed. */
  async signaturePage(of: { packageId: string } | { revisionId: string }): Promise<Pdf> {
    const { number, page } = await this.#uow.read(async (db) => {
      const p = await this.#d.packages.view(db, 'packageId' in of ? of.packageId : (await this.#releasedFile(db, of.revisionId)).packageId), entries = [];
      ensure(p.status === 'released' && p.releasedAt, 'a signature page exists only after the release');
      for (const e of p.entries) entries.push({ action: e.action === 'withdraw' ? 'Withdrawn' : 'Released', key: e.key, revision: e.label, contentHash: (await this.#items.revision(db, e.revisionId)).contentHash, pdf: (e.type === this.documents.type && (await this.#frozen(db, e.revisionId, p.id))?.sha256) || '' });
      const signatures = p.signatures.filter((s) => s.counts).map((s) => ({ name: s.signerName, actingFor: s.actingForName ?? '', meaning: `${s.meaning[0]!.toUpperCase()}${s.meaning.slice(1)}${s.approvalFunction ? ` for ${{ engineering: 'Engineering', quality: 'Quality', risk: 'Risk' }[s.approvalFunction] ?? s.approvalFunction}` : ''}`, time: minute(s.signedAt) }));
      return { number: p.number, page: signaturePage({ company: (await this.#d.company?.(db)) ?? '', test: await isTestInstallation(db), number: p.number, title: p.title, changeRequest: p.changeRequestRef ?? '', releasedAt: minute(p.releasedAt), manifestHash: p.manifestHash, signatures, entries }) };
    });
    return { name: `Signature page of package ${number}.pdf`, bytes: await this.#toPdf(page) };
  }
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
    ensure((await filesById(db, allPictures({ texts }))).reduce((sum, f) => sum + f.size, 0) <= maxPictureBytes, `the pictures of a document may have ${maxPictureBytes / 1e6} MB together; upload smaller versions`);
    return { ...input, texts };
  }
  async #templateOf(db: Db, revisionId: string) {
    const revision = await this.#items.revision(db, revisionId), item = await this.#items.item(db, revision.itemId);
    ensure(item.type === this.templates.type, 'that is not a template');
    return { name: `${item.key}, revision ${revisionLabel(revision.number)}`, newest: await this.#items.released(db, item.id) };
  }
}
