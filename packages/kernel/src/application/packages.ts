import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { DomainError, ensure, found } from '../domain/errors.ts';
import { contentHash, type Json } from '../domain/hash.ts';
import { correctionProblems } from '../domain/correction.ts';
import { ensurePackageMove, packageContentProblems, revisionLabel, type ChangePath, type PackageMeaning, type PackageEntryFacts, type PackageKind, type PackageStatus } from '../domain/package.ts';
import { itemRevisions, items, packageEntries, packages, signatures } from '../infrastructure/schema.ts';
import { once, remembering } from '../infrastructure/read-cache.ts';
import { userId, type Actor, type Db, type Tx, type UnitOfWork } from '../infrastructure/unit-of-work.ts';
import type { EvidenceService } from './evidence.ts';
import { anyFileBlocked, blockedFiles } from './file-blocks.ts';
import { sourcesOf } from './import-sources.ts';
import type { ItemService } from './items.ts';
import { openApprovals } from './open-approvals.ts';
import type { Approval, ApprovalFacts, ApprovalPolicy, IdentityConfirmations } from './ports.ts';
import type { TraceService } from './trace.ts';

export type Package = typeof packages.$inferSelect;
export type Releasing = { kind: PackageKind; path: ChangePath | null; changeRequestId: string | null; entries: Pick<Entry, 'item' | 'revision'>[]; withdrawn: Entry['item'][] };
/** Everyone who worked on what this package completes, or null. */
export type WorkersOf = (db: Db, releasing: Releasing) => Promise<string[] | null>;
/** Returns readable problems for items about to be released. */
export type ReleaseBlocker = (db: Db, releasing: Releasing) => Promise<string[]>;
type Entry = { entry: typeof packageEntries.$inferSelect; item: typeof items.$inferSelect; revision: typeof itemRevisions.$inferSelect };

/** The packages that released earlier revisions of an item, oldest first. */
export async function releasesOf(db: Db, itemId: string) {
  return db.select({ number: itemRevisions.number, releasedAt: packages.releasedAt, packageNumber: packages.number, title: packages.title, changeRequestRef: packages.changeRequestRef, changeRequestId: packages.changeRequestId, packageId: packages.id })
    .from(packageEntries).innerJoin(packages, eq(packages.id, packageEntries.packageId)).innerJoin(itemRevisions, eq(itemRevisions.id, packageEntries.revisionId))
    .where(and(eq(packageEntries.itemId, itemId), eq(packageEntries.action, 'release'), eq(packages.status, 'released'))).orderBy(itemRevisions.number);
}

export class PackageService {
  readonly #items: ItemService;
  readonly #trace: TraceService;
  readonly #policy: ApprovalPolicy;
  readonly #identity: IdentityConfirmations;
  readonly #evidence: EvidenceService;
  readonly #blockers: ReleaseBlocker[] = [];
  #workersOf: WorkersOf = async () => null;
  constructor(itemService: ItemService, trace: TraceService, policy: ApprovalPolicy, identity: IdentityConfirmations, evidence: EvidenceService) {
    this.#items = itemService; this.#trace = trace; this.#policy = policy; this.#identity = identity; this.#evidence = evidence;
  }
  /** Lets a context say who worked on the change that a package releases (IND-9). */
  setWorkers(workers: WorkersOf): void { this.#workersOf = workers; }
  /** Lets a context stop a release for a reason outside the content itself, such as an open action from a design review. */
  addBlocker(blocker: ReleaseBlocker): void { this.#blockers.push(blocker); }

  async create(tx: Tx, input: { kind: PackageKind; path?: ChangePath | undefined; title: string; changeRequest?: { id: string; key: string } | undefined }): Promise<string> {
    await this.#items.ensureContributor(tx);
    ensure((input.kind === 'change') === (input.path !== undefined), 'a change package, and only a change package, needs a minor or major path');
    ensure(input.title.trim(), 'a title is required');
    const id = randomUUID(), values = { kind: input.kind, path: input.path ?? null, title: input.title, changeRequestRef: input.changeRequest?.key ?? null, changeRequestId: input.changeRequest?.id ?? null };
    await tx.db.insert(packages).values({ id, ...values, status: 'open', createdBy: userId(tx) });
    await tx.audit({ action: 'package created', objectType: 'package', objectId: id, after: values });
    return id;
  }

  async addDraft(tx: Tx, packageId: string, revisionId: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    const revision = await this.#items.revision(tx.db, revisionId);
    ensure(revision.status === 'draft', 'only a draft can be added for release');
    await this.#add(tx, packageId, revision, 'release', null);
  }
  async addWithdrawal(tx: Tx, packageId: string, itemId: string, reason: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    ensure(reason.trim(), 'a reason is required');
    const item = await this.#items.item(tx.db, itemId);
    ensure(!(await this.#items.open(tx.db, itemId)), `${item.key} has an open draft; discard it first`);
    const released = await this.#items.released(tx.db, itemId);
    ensure(released, `${item.key} has no released revision to withdraw`);
    await this.#add(tx, packageId, released, 'withdraw', reason);
  }
  async #add(tx: Tx, packageId: string, revision: typeof itemRevisions.$inferSelect, action: 'release' | 'withdraw', reason: string | null) {
    const pkg = await this.#open(tx.db, packageId);
    const item = await this.#items.item(tx.db, revision.itemId);
    ensure(!item.heldByPackageId, `${item.key} is already in a package`, 'REL-2');
    await tx.db.update(items).set({ heldByPackageId: pkg.id }).where(eq(items.id, item.id));
    await tx.db.insert(packageEntries).values({ packageId, itemId: item.id, revisionId: revision.id, action, reason, addedBy: userId(tx) });
    await tx.audit({ action: `item added to ${action}`, objectType: 'package', objectId: packageId, after: { itemId: item.id, key: item.key, revisionId: revision.id }, reason: reason ?? undefined });
  }
  async remove(tx: Tx, packageId: string, itemId: string): Promise<void> {
    await this.#items.ensureContributor(tx);
    await this.#open(tx.db, packageId);
    const removed = await tx.db.delete(packageEntries).where(and(eq(packageEntries.packageId, packageId), eq(packageEntries.itemId, itemId))).returning();
    found(removed[0], 'package entry');
    await tx.db.update(items).set({ heldByPackageId: null }).where(eq(items.id, itemId));
    await tx.audit({ action: 'item removed', objectType: 'package', objectId: packageId, before: { itemId, revisionId: removed[0]!.revisionId } });
  }

  /** Prepares what must be fixed for review, such as PDFs, and then submits. Slow work stays outside the transaction. */
  async prepareAndSubmit(uow: UnitOfWork, actor: Actor, packageId: string): Promise<void> {
    const drafts = await uow.read(async (db) => {
      await this.#items.ensureContributor({ db, actor });
      const pkg = await this.package(db, packageId);
      ensurePackageMove(pkg.status, 'in_review');
      const entries = (await this.#entries(db, packageId)).filter((e) => e.entry.action === 'release' && this.#items.handler(e.item.type).prepare);
      if (entries.length) await this.#ensureReady(db, pkg); // Nothing is made for a package that cannot be submitted anyway.
      return entries.map((e) => ({ id: e.revision.id, handler: this.#items.handler(e.item.type) }));
    });
    const prepared = new Map<string, unknown>();
    for (const { id, handler } of drafts) prepared.set(id, await handler.prepare!(packageId, id));
    await uow.run(actor, (tx) => this.submit(tx, packageId, prepared));
  }
  async #ensureReady(db: Db, pkg: Package): Promise<void> {
    const problems = await this.releaseProblems(db, pkg);
    ensure(problems.length === 0, `the package is not ready: ${problems.join('; ')}`);
  }

  async submit(tx: Tx, packageId: string, prepared: Map<string, unknown> = new Map()): Promise<void> {
    await this.#items.ensureContributor(tx);
    const pkg = await this.package(tx.db, packageId);
    ensurePackageMove(pkg.status, 'in_review');
    await this.#ensureReady(tx.db, pkg);
    for (const { entry, item, revision } of await this.#entries(tx.db, packageId)) {
      const handler = this.#items.handler(item.type);
      if (entry.action === 'release' && handler.freeze) await handler.freeze(tx, packageId, revision.id, prepared.get(revision.id));
    }
    await tx.db.update(packages).set({ status: 'in_review', round: pkg.round + 1 }).where(eq(packages.id, packageId));
    await this.#setDraftStatus(tx.db, packageId, 'in_review');
    const { hash } = await this.manifest(tx.db, packageId);
    await tx.audit({ action: 'package submitted', objectType: 'package', objectId: packageId, after: { round: pkg.round + 1, manifestHash: hash } });
  }

  /** Sends a package back for more work. Signatures already given are kept but stop counting (SIG-2). */
  async returnForWork(tx: Tx, packageId: string, reason: string): Promise<void> {
    const pkg = await this.package(tx.db, packageId);
    ensurePackageMove(pkg.status, 'open');
    ensure(reason.trim(), 'a reason is required');
    if (pkg.createdBy !== userId(tx) && !(await this.#policy.mayReturn(tx.db, userId(tx)))) throw new DomainError('only its creator or an approver can return a package', { kind: 'forbidden' });
    await tx.db.update(packages).set({ status: 'open' }).where(eq(packages.id, packageId));
    await this.#setDraftStatus(tx.db, packageId, 'draft');
    await tx.audit({ action: 'package returned', objectType: 'package', objectId: packageId, before: { status: pkg.status }, reason });
  }

  async cancel(tx: Tx, packageId: string, reason: string): Promise<void> {
    const pkg = await this.package(tx.db, packageId);
    ensurePackageMove(pkg.status, 'cancelled');
    ensure(reason.trim(), 'a reason is required');
    if (pkg.createdBy !== userId(tx) && !(await this.#policy.mayReturn(tx.db, userId(tx)))) throw new DomainError('only its creator or an approver can cancel a package', { kind: 'forbidden' });
    await this.#setDraftStatus(tx.db, packageId, 'draft');
    await tx.db.update(packages).set({ status: 'cancelled' }).where(eq(packages.id, packageId));
    await tx.db.update(items).set({ heldByPackageId: null }).where(eq(items.heldByPackageId, packageId));
    await tx.audit({ action: 'package cancelled', objectType: 'package', objectId: packageId, before: { status: pkg.status }, reason });
  }

  async sign(tx: Tx, input: { packageId: string; manifestHash: string; meaning: PackageMeaning; approvalFunction?: string | undefined; confirmation: string }): Promise<void> {
    const signer = userId(tx);
    const approvalFunction = input.approvalFunction ?? null;
    const pkg = await this.package(tx.db, input.packageId);
    ensure(pkg.status === 'in_review', 'only a package in review can be signed');
    const { hash } = await this.manifest(tx.db, pkg.id);
    ensure(hash === input.manifestHash, 'the content is not what was shown to the signer', 'SIG-1');
    ensure((input.meaning === 'approved') === (approvalFunction !== null), 'an approval, and only an approval, names the function it is given for', 'SIG-1');
    if (approvalFunction) { const blocked = await this.#blocked(tx.db, pkg.id, true); ensure(blocked.length === 0, blocked.join('; '), 'FIL-3'); }
    await this.#identity.consume(tx, input.confirmation, { subjectId: pkg.id, manifestHash: hash, meaning: input.meaning, approvalFunction });

    let actingFor: { id: string; name: string } | null = null;
    const facts = await this.#facts(tx.db, pkg);
    const counting: Approval[] = await this.#countingApprovals(tx.db, pkg.id, hash);
    if (approvalFunction) {
      ensure(this.#policy.required(facts).includes(approvalFunction), `${approvalFunction} approval is not needed for this package`);
      ensure(!counting.some((a) => a.approvalFunction === approvalFunction), `${approvalFunction} approval was already given`);
      const eligible = await this.#policy.eligibility(tx.db, signer, approvalFunction);
      if (!eligible) throw new DomainError(`you are not an approver for ${approvalFunction}`, { kind: 'forbidden' });
      actingFor = eligible.actingFor;
      counting.push({ userId: signer, approvalFunction });
      const blocking = this.#policy.problems(facts, counting).filter((p) => p.kind === 'independence');
      ensure(blocking.length === 0, `this approval is not independent: ${blocking.map((p) => p.text).join('; ')}`, 'SIG-4');
    }
    await tx.db.insert(signatures).values({ id: randomUUID(), packageId: pkg.id, manifestHash: hash, meaning: input.meaning, approvalFunction, userId: signer, signerName: tx.actor.name, actingForUserId: actingFor?.id ?? null, actingForName: actingFor?.name ?? null });
    await tx.audit({ action: `package signed as ${input.meaning}`, objectType: 'package', objectId: pkg.id, after: { manifestHash: hash, approvalFunction, actingFor } });
    if (approvalFunction && this.#policy.problems(facts, counting).length === 0) {
      ensurePackageMove(pkg.status, 'approved');
      await tx.db.update(packages).set({ status: 'approved' }).where(eq(packages.id, pkg.id));
      await tx.audit({ action: 'package approved', objectType: 'package', objectId: pkg.id, after: { manifestHash: hash } });
    }
  }

  /** Releases everything in the package or nothing (REL-3). All rules are checked again here. */
  async release(tx: Tx, packageId: string): Promise<void> {
    const pkg = await this.package(tx.db, packageId);
    ensurePackageMove(pkg.status, 'released');
    if (!(await this.#policy.mayRelease(tx.db, userId(tx)))) throw new DomainError('you may not release packages', { kind: 'forbidden' });
    const problems = await this.releaseProblems(tx.db, pkg);
    const { manifest, hash } = await this.manifest(tx.db, packageId);
    const given = await this.#countingApprovals(tx.db, packageId, hash);
    problems.push(...this.#policy.problems(await this.#facts(tx.db, pkg), given).map((p) => p.text), ...(await this.#policy.signatureProblems(tx.db, given)));
    ensure(problems.length === 0, `the package cannot be released: ${problems.join('; ')}`, 'SIG-4');

    const now = new Date();
    for (const { entry, item, revision } of await this.#entries(tx.db, packageId)) {
      if (entry.action === 'withdraw') {
        await tx.db.update(itemRevisions).set({ status: 'withdrawn' }).where(eq(itemRevisions.id, revision.id));
      } else {
        await tx.db.update(itemRevisions).set({ status: 'superseded' }).where(and(eq(itemRevisions.itemId, item.id), eq(itemRevisions.status, 'released')));
        await tx.db.update(itemRevisions).set({ status: 'released', releasedAt: now }).where(eq(itemRevisions.id, revision.id));
        await this.#items.handler(item.type).onRelease?.(tx, revision.id);
      }
      await tx.db.update(items).set({ heldByPackageId: null }).where(eq(items.id, item.id));
      await tx.audit({ action: entry.action === 'withdraw' ? 'item withdrawn' : 'revision released', objectType: 'item', objectId: item.id, after: { revisionId: revision.id, contentHash: revision.contentHash, packageId } });
    }
    await tx.db.update(packages).set({ status: 'released', releasedAt: now, signedManifest: manifest }).where(eq(packages.id, packageId));
    await tx.audit({ action: 'package released', objectType: 'package', objectId: packageId, after: { manifestHash: hash } });
  }

  /** Packages that this person can approve or release now. */
  async waitingFor(db: Db, userId: string) {
    const result = [];
    for (const pkg of await this.list(db)) {
      const release = pkg.status === 'approved' && (await this.#policy.mayRelease(db, userId));
      let approvals: Awaited<ReturnType<typeof openApprovals>> = [];
      if (pkg.status === 'in_review' && (await this.#blocked(db, pkg.id, true)).length === 0) {
        const full = await this.package(db, pkg.id), { hash } = await this.manifest(db, pkg.id);
        approvals = await openApprovals(this.#policy, db, await this.#facts(db, full), await this.#countingApprovals(db, pkg.id, hash), userId);
      }
      if (release || approvals.length) result.push({ id: pkg.id, number: pkg.number, title: pkg.title, approvals, release, changeRequestId: pkg.changeRequestId });
    }
    return result;
  }

  async package(db: Db, packageId: string): Promise<Package> {
    return found((await db.select().from(packages).where(eq(packages.id, packageId)))[0], 'package');
  }

  /** The exact content a signature covers. Kept at release, because links can be confirmed again later. */
  async manifest(db: Db, packageId: string): Promise<{ manifest: Json; hash: string }> {
    const pkg = await this.package(db, packageId);
    if (pkg.signedManifest) return { manifest: pkg.signedManifest, hash: contentHash(pkg.signedManifest) };
    const entries = await this.#entries(db, packageId), frozen = new Map<string, Json>();
    for (const { entry, item, revision } of entries) { const fixed = entry.action === 'release' ? await this.#items.handler(item.type).frozen?.(db, revision.id) : null; if (fixed) frozen.set(revision.id, fixed); }
    const links = await this.#trace.links(db, { dependentRevisionIds: entries.filter((e) => e.entry.action === 'release').map((e) => e.revision.id) });
    const evidence = await this.#evidence.links(db, { dependentRevisionIds: entries.filter((e) => e.entry.action === 'release').map((e) => e.revision.id) });
    const sources = await sourcesOf(db, entries.map((e) => e.revision.id));
    const sourceOf = (revisionId: string) => { const s = sources.get(revisionId); return s && { importKey: s.importKey, oldNumber: s.oldNumber, document: s.document, documentRevision: s.documentRevision, place: s.place, oldRatings: s.oldRatings }; };
    // Signatures cover these lists in order, so the manifest sorts them itself. By code point, which no setting of a server changes.
    const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    const linksOf = (revisionId: string) => links.filter((l) => l.dependentRevisionId === revisionId).sort((a, b) => byCode(a.type, b.type) || byCode(a.upstreamKey, b.upstreamKey));
    const evidenceOf = (revisionId: string) => evidence.filter((l) => l.dependentRevisionId === revisionId).sort((a, b) => byCode(a.recordKey, b.recordKey)).map((l) => ({ recordId: l.recordId, recordKey: l.recordKey, assessedHash: l.assessedHash }));
    const manifest: Json = {
      package: { id: pkg.id, number: pkg.number, round: pkg.round, kind: pkg.kind, path: pkg.path, title: pkg.title, changeRequestRef: pkg.changeRequestRef, ...(pkg.changeRequestId ? { changeRequestId: pkg.changeRequestId } : {}) },
      entries: entries.map(({ entry, item, revision }) => ({
        action: entry.action, reason: entry.reason, itemId: item.id, key: item.key, type: item.type, revisionId: revision.id, number: revision.number, contentHash: revision.contentHash,
        links: linksOf(revision.id).map((l) => ({ type: l.type, upstreamItemId: l.upstreamItemId, upstreamKey: l.upstreamKey, assessedRevisionId: l.lastAssessment?.revisionId ?? null, assessedHash: l.lastAssessment?.hash ?? null })),
        // Present only where used, so packages signed before evidence existed keep their hash.
        ...(evidenceOf(revision.id).length ? { evidence: evidenceOf(revision.id) } : {}),
        ...(sourceOf(revision.id) ? { source: sourceOf(revision.id)! } : {}), // IMP-2
        ...(frozen.has(revision.id) ? { frozen: frozen.get(revision.id)! } : {}), // REL-4
      })),
    };
    return { manifest, hash: contentHash(manifest) };
  }

  async list(db: Db): Promise<Omit<Package, 'signedManifest'>[]> {
    return (await once(db, 'packages', async () => db.select().from(packages).orderBy(desc(packages.number)))).map(({ signedManifest: _, ...p }) => p);
  }

  /** What a package releases or withdraws, without the content, with the number of the released revision that each one followed. */
  async entries(db: Db, packageId: string) {
    const entries = await this.#entries(db, packageId);
    // Read from the revisions, because what was released at setup is in no package.
    const earlier = entries.length ? await db.select({ itemId: itemRevisions.itemId, number: itemRevisions.number }).from(itemRevisions).where(and(inArray(itemRevisions.itemId, entries.map((e) => e.item.id)), isNotNull(itemRevisions.releasedAt))).orderBy(desc(itemRevisions.number)) : [];
    return entries.map(({ entry, item, revision }) => ({ action: entry.action, reason: entry.reason, item, revision, previousNumber: earlier.find((r) => r.itemId === item.id && r.number < revision.number)?.number ?? null }));
  }

  async contents(db: Db, packageId: string) {
    const entries = await this.#entries(db, packageId);
    await this.#preload(db, entries);
    const links = await this.#trace.links(db, { dependentRevisionIds: entries.filter((e) => e.entry.action === 'release').map((e) => e.revision.id) });
    const sources = await sourcesOf(db, entries.map((e) => e.revision.id)), result = [];
    const earlier = entries.length ? await db.select().from(itemRevisions).where(and(inArray(itemRevisions.itemId, entries.map((e) => e.item.id)), isNotNull(itemRevisions.releasedAt))).orderBy(desc(itemRevisions.number)) : [];
    for (const { entry, item, revision } of entries) {
      const handler = this.#items.handler(item.type);
      const previous = entry.action === 'withdraw' ? undefined : earlier.find((r) => r.itemId === item.id && r.number < revision.number);
      result.push({
        action: entry.action, reason: entry.reason, itemId: item.id, key: item.key, type: item.type, revisionId: revision.id, label: revisionLabel(revision.number), content: await handler.loadContent(db, revision.id), facts: (await handler.facts?.(db, revision.id)) ?? [],
        previous: previous ? { label: revisionLabel(previous.number), content: await handler.loadContent(db, previous.id) } : null,
        links: links.filter((l) => l.dependentRevisionId === revision.id), evidence: await this.#evidence.links(db, { dependentRevisionIds: [revision.id] }), source: sources.get(revision.id) ?? null,
      });
    }
    return result;
  }

  async view(db: Db, packageId: string) {
    const pkg = await this.package(db, packageId), { signedManifest: _, ...details } = pkg;
    await this.#preload(db, await this.#entries(db, packageId));
    const { manifest, hash } = await this.manifest(db, packageId);
    const facts = await this.#facts(db, pkg);
    const all = await db.select().from(signatures).where(eq(signatures.packageId, packageId)).orderBy(signatures.signedAt);
    return {
      ...details, manifest, manifestHash: hash, entries: await this.contents(db, packageId), authors: facts.authors, workers: facts.workers ?? null, requiredApprovals: this.#policy.required(facts),
      signatures: all.map((s) => ({ ...s, counts: s.manifestHash === hash })),
      problems: pkg.status === 'released' || pkg.status === 'cancelled' ? [] : [...await this.releaseProblems(db, pkg), ...this.#policy.problems(facts, await this.#countingApprovals(db, packageId, hash)).map((p) => p.text)],
    };
  }

  /** Everything except approvals that would block release. */
  async releaseProblems(database: Db, pkg: Package): Promise<string[]> {
    const db = remembering(database), entries = await this.#entries(db, pkg.id); // The check writes nothing, so it reads each row once.
    await this.#preload(db, entries);
    const facts: PackageEntryFacts[] = [];
    for (const { entry, item } of entries) facts.push({ key: item.key, action: entry.action, previouslyReleased: (await this.#items.released(db, item.id)) !== undefined, approvalClass: this.#items.handler(item.type).approvalClass });
    const problems = packageContentProblems(pkg.kind, pkg.changeRequestId !== null, facts);
    const projected = new Map<string, string | null>();
    const releasing = new Set<string>();
    for (const { entry, item, revision } of entries) {
      const handler = this.#items.handler(item.type);
      if (contentHash(await handler.loadContent(db, revision.id)) !== revision.contentHash) problems.push(`${item.key}: stored content does not match its recorded hash`);
      projected.set(item.id, entry.action === 'withdraw' ? null : revision.contentHash);
      if (entry.action === 'release') {
        releasing.add(revision.id);
        problems.push(...(await handler.releaseProblems(db, revision.id)).map((p) => `${item.key}: ${p}`));
      }
    }
    // An item that other content refers to cannot be withdrawn.
    for (const { item } of entries.filter((e) => e.entry.action === 'withdraw')) {
      for (const r of await this.#items.referrers(db, item.id)) {
        if (releasing.has(r.id) || (r.status === 'released' && !projected.has(r.itemId))) problems.push(`${(await this.#items.item(db, r.itemId)).key} still refers to ${item.key}, so it cannot be withdrawn`);
      }
    }
    for (const l of await this.#evidence.links(db, { dependentRevisionIds: [...releasing] })) if (l.state === 'suspect') problems.push(`${l.dependentKey} relies on ${l.recordKey}, but ${l.reasons.join(' and ')} (REL-5)`);
    for (const blocker of this.#blockers) problems.push(...(await blocker(db, this.#releasing(pkg, entries))));
    if (pkg.kind === 'administrative') problems.push(...(await this.#beyondWording(db, entries, releasing)));
    problems.push(...(await this.#blocked(db, pkg.id, false)));
    // TRC-5: links from the released items, and links to them from items that stay as they are.
    for (const l of await this.#trace.links(db, { dependentRevisionIds: [...releasing] }, projected)) if (l.state === 'suspect') problems.push(`${l.dependentKey} has a suspect link to ${l.upstreamKey} (TRC-5)`);
    for (const l of await this.#trace.links(db, { upstreamItemIds: [...projected.keys()] }, projected)) {
      if (!projected.has(l.dependentItemId) && l.dependentStatus === 'released' && l.state !== 'current') problems.push(`${l.dependentKey} depends on ${l.upstreamKey} and has not been assessed for this change (TRC-5)`);
    }
    return problems;
  }

  /** CHG-7: an administrative change has one approval, so the system itself refuses everything except corrected wording. */
  async #beyondWording(db: Db, entries: Entry[], releasing: Set<string>): Promise<string[]> {
    const problems: string[] = [], refuse = (key: string, what: string) => problems.push(`${key}: ${what}, so this is not an administrative change (CHG-7)`);
    for (const { item, revision } of entries.filter((e) => e.entry.action === 'release')) {
      const previous = await this.#items.released(db, item.id), handler = this.#items.handler(item.type);
      if (!previous) continue; // Reported as new content.
      for (const p of correctionProblems(await handler.loadContent(db, previous.id), await handler.loadContent(db, revision.id), handler.wording ?? [])) refuse(item.key, p);
      const files = async (id: string) => [...((await handler.files?.(db, id)) ?? [])].sort().join();
      if ((await files(previous.id)) !== (await files(revision.id))) refuse(item.key, 'its files changed');
      for (const p of (await handler.shownDataChanged?.(db, previous.id, revision.id)) ?? []) refuse(item.key, p);
      const links = async (id: string) => new Map((await this.#trace.links(db, { dependentRevisionIds: [id] })).map((l) => [`${l.type} ${l.upstreamItemId}`, l.lastAssessment?.revisionId ?? '']));
      const before = await links(previous.id), after = await links(revision.id);
      if ([...before.keys()].sort().join() !== [...after.keys()].sort().join()) refuse(item.key, 'its links changed');
      // A link may be confirmed again only for wording that is corrected in this same package.
      else if ([...after].some(([l, seen]) => seen !== before.get(l) && !releasing.has(seen))) refuse(item.key, 'a link was confirmed for another revision');
      const evidence = async (id: string) => (await this.#evidence.links(db, { dependentRevisionIds: [id] })).map((l) => `${l.recordId} ${l.assessedHash}`).sort().join();
      if ((await evidence(previous.id)) !== (await evidence(revision.id))) refuse(item.key, 'its evidence changed');
    }
    return problems;
  }

  /** FIL-3: blocked files that items about to be released rely on. A release already reports evidence through its links. */
  async #blocked(db: Db, packageId: string, withEvidence: boolean): Promise<string[]> {
    if (!(await anyFileBlocked(db))) return [];
    const entries = (await this.#entries(db, packageId)).filter((e) => e.entry.action === 'release'), sources = await sourcesOf(db, entries.map((e) => e.revision.id)), problems: string[] = [];
    for (const { item, revision } of entries) {
      const source = sources.get(revision.id), blocked = await blockedFiles(db, { fileIds: (await this.#items.handler(item.type).files?.(db, revision.id)) ?? [], importIds: source ? [source.importId] : [] });
      if (withEvidence) for (const l of await this.#evidence.links(db, { dependentRevisionIds: [revision.id] })) blocked.push(...(await this.#evidence.blocked(db, l.recordId)));
      problems.push(...blocked.map((p) => `${item.key}: ${p}`));
    }
    return problems;
  }
  #releasing(pkg: Package, entries: Entry[]): Releasing { return { kind: pkg.kind, path: pkg.path, changeRequestId: pkg.changeRequestId, entries: entries.filter((e) => e.entry.action === 'release'), withdrawn: entries.filter((e) => e.entry.action === 'withdraw').map((e) => e.item) }; }
  /** Reads at once what the entries are then looked at for one by one. */
  #preload(db: Db, entries: Entry[]) { return this.#items.preload(db, entries.map((e) => ({ itemId: e.item.id, revisionId: e.revision.id, type: e.item.type }))); }
  async #open(db: Db, packageId: string): Promise<Package> {
    const pkg = await this.package(db, packageId);
    ensure(pkg.status === 'open', 'the package is not open for changes', 'SIG-2');
    return pkg;
  }
  async #entries(db: Db, packageId: string): Promise<Entry[]> {
    return db.select({ entry: packageEntries, item: items, revision: itemRevisions }).from(packageEntries)
      .innerJoin(items, eq(items.id, packageEntries.itemId)).innerJoin(itemRevisions, eq(itemRevisions.id, packageEntries.revisionId))
      .where(eq(packageEntries.packageId, packageId)).orderBy(items.key);
  }
  async #setDraftStatus(db: Db, packageId: string, status: Extract<PackageStatus, 'in_review'> | 'draft') {
    const ids = (await this.#entries(db, packageId)).filter((e) => e.entry.action === 'release').map((e) => e.revision.id);
    if (ids.length) await db.update(itemRevisions).set({ status }).where(inArray(itemRevisions.id, ids));
  }
  async #facts(db: Db, pkg: Package): Promise<ApprovalFacts> {
    const entries = await this.#entries(db, pkg.id);
    const drafts = entries.filter((e) => e.entry.action === 'release').map((e) => e.revision.id);
    const authors = await this.#items.authorsOfRevisions(db, drafts);
    const withdrawers = entries.filter((e) => e.entry.action === 'withdraw').map((e) => e.entry.addedBy);
    const classes = new Set<string>();
    for (const { entry, item, revision } of entries) {
      const handler = this.#items.handler(item.type);
      classes.add(handler.approvalClass);
      if (entry.action === 'release') for (const c of (await handler.shownClasses?.(db, revision.id)) ?? []) classes.add(c);
    }
    const workers = await this.#workersOf(db, this.#releasing(pkg, entries)), facts = { kind: pkg.kind, path: pkg.path, approvalClasses: [...classes].sort(), authors: [...new Set([...authors, ...withdrawers])].sort() };
    return workers ? { ...facts, workers: [...new Set([...facts.authors, ...workers])].sort() } : facts;
  }
  async #countingApprovals(db: Db, packageId: string, hash: string) {
    const rows = await db.select().from(signatures).where(and(eq(signatures.packageId, packageId), eq(signatures.manifestHash, hash), eq(signatures.meaning, 'approved')));
    return rows.map((s) => ({ userId: s.userId, approvalFunction: s.approvalFunction!, actingForUserId: s.actingForUserId, signedAt: s.signedAt }));
  }
}
