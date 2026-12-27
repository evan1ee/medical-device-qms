import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { Approvers, firstSetup, workPermissions, type RosterEntry } from '@qms/access';
import { EvidenceService, ItemService, PackageService, RecordService, TraceService, UnitOfWork, type Actor, type IdentityConfirmations, type ItemTypeHandler, type Json, type PackageKind, type ChangePath } from '@qms/kernel';
import { testDatabase } from '@qms/testing';

/** Two small sample contexts with their own tables stand in for Design and Risk. */
class SampleHandler implements ItemTypeHandler {
  readonly type: string; readonly table: string; readonly approvalClass: ItemTypeHandler['approvalClass'];
  failOnRelease = false;
  wording: string[] = [];
  constructor(type: string, table: string, approvalClass: ItemTypeHandler['approvalClass']) { this.type = type; this.table = table; this.approvalClass = approvalClass; }
  async loadContent(db: Parameters<ItemTypeHandler['loadContent']>[0], id: string): Promise<Json> {
    return (await db.execute<{ text: string }>(sql`select text from ${sql.raw(this.table)} where revision_id = ${id}`)).rows[0] ?? null;
  }
  async copyContent(tx: Parameters<ItemTypeHandler['copyContent']>[0], from: string, to: string) {
    await tx.db.execute(sql`insert into ${sql.raw(this.table)} select ${to}::uuid, text from ${sql.raw(this.table)} where revision_id = ${from}`);
  }
  async releaseProblems(db: Parameters<ItemTypeHandler['loadContent']>[0], id: string) {
    return ((await this.loadContent(db, id)) as { text: string }).text === '' ? ['text is empty'] : [];
  }
  async onRelease() { if (this.failOnRelease) throw new Error('simulated failure in the second context'); }
}

export type World = Awaited<ReturnType<typeof createWorld>>;

export async function createWorld({ testInstallation = false } = {}) {
  const db = await testDatabase(inject('postgresUrl'));
  await db.owner.query(`
    create schema sample_a; create schema sample_b;
    create table sample_a.content (revision_id uuid primary key references kernel.item_revisions, text text not null);
    create table sample_b.content (revision_id uuid primary key references kernel.item_revisions, text text not null);
    create trigger guard before insert or update or delete on sample_a.content for each row execute function kernel.guard_content('revision_id');
    create trigger guard before insert or update or delete on sample_b.content for each row execute function kernel.guard_content('revision_id');
    grant usage on schema sample_a, sample_b to qms_app; grant select, insert, update on sample_a.content, sample_b.content to qms_app;`);
  const uow = new UnitOfWork(db.app);
  const items = new ItemService(workPermissions);
  const trace = new TraceService(items);
  const approvers = new Approvers(items);
  const identity: IdentityConfirmations = { async consume() {} }; // Re-authentication itself is tested with the Access context.
  const records = new RecordService(identity, workPermissions);
  const evidence = new EvidenceService(items, records, approvers, identity);
  const packages = new PackageService(items, trace, approvers, identity, evidence);
  const requirement = new SampleHandler('sample.requirement', 'sample_a.content', 'standard');
  const risk = new SampleHandler('sample.risk', 'sample_b.content', 'risk');
  const protocol = new SampleHandler('sample.protocol', 'sample_a.content', 'protocol');
  requirement.wording = ['text'];
  for (const h of [requirement, risk, protocol]) items.register(h);

  const person = (name: string, ...functions: [RosterEntry['approvalFunction'], RosterEntry['capacity']][]) => ({ username: name, fullName: `Full ${name}`, temporaryPassword: 'temporary-password', systemAdministrator: name === 'admin', workRoles: ['contributor' as const, 'tester' as const], functions: functions.map(([approvalFunction, capacity]) => ({ approvalFunction, capacity })) });
  await firstSetup(uow, approvers, { appointmentRecord: 'APPOINTMENT-1', testInstallation, users: [
    person('admin'), person('author'), person('writer'), person('eng', ['engineering', 'approver'], ['risk', 'approver']), person('qual', ['quality', 'approver']),
    person('third', ['engineering', 'delegate'], ['quality', 'delegate'], ['regulatory', 'delegate']), person('reg', ['regulatory', 'approver']),
  ] });
  const rows = (await db.owner.query<{ id: string; username: string; full_name: string }>('select id, username, full_name from access.users')).rows;
  const who = Object.fromEntries(rows.map((r) => [r.username, { kind: 'user', id: r.id, name: r.full_name }])) as Record<'admin' | 'author' | 'writer' | 'eng' | 'qual' | 'third' | 'reg', Extract<Actor, { kind: 'user' }>>;

  let n = 0;
  const handlerOf = (type: string) => ({ 'sample.requirement': requirement, 'sample.risk': risk, 'sample.protocol': protocol })[type]!;
  const api = {
    draft: (type = 'sample.requirement', text = 'text', actor: Actor = who.author) => uow.run(actor, async (tx) => {
      const key = `X-${++n}`;
      return { key, ...(await items.create(tx, { type, key }, async (id) => { await tx.db.execute(sql`insert into ${sql.raw(handlerOf(type).table)} values (${id}, ${text})`); })) };
    }),
    write: (revisionId: string, text: string, actor: Actor = who.author, type = 'sample.requirement') => uow.run(actor, (tx) => items.edit(tx, revisionId, async () => { await tx.db.execute(sql`update ${sql.raw(handlerOf(type).table)} set text = ${text} where revision_id = ${revisionId}`); })),
    revise: (itemId: string, actor: Actor = who.author) => uow.run(actor, (tx) => items.revise(tx, itemId)),
    link: (dependentRevisionId: string, upstreamRevisionId: string, actor: Actor = who.author) => uow.run(actor, (tx) => trace.link(tx, { type: 'depends_on', dependentRevisionId, upstreamRevisionId, rationale: 'checked' })),
    assess: (linkId: string, upstreamRevisionId: string, actor: Actor = who.author) => uow.run(actor, (tx) => trace.assess(tx, { linkId, upstreamRevisionId, rationale: 'no change needed' })),
    /** Change Requests themselves are tested in change.test.ts. Here, any reference counts as an accepted one. */
    pack: (revisionIds: string[], kind: PackageKind = 'baseline', { path, changeRequestRef }: { path?: ChangePath; changeRequestRef?: string } = {}, actor: Actor = who.author) => uow.run(actor, async (tx) => {
      const id = await packages.create(tx, { kind, title: 'Package', path, changeRequest: changeRequestRef ? { id: randomUUID(), key: changeRequestRef } : undefined });
      for (const r of revisionIds) await packages.addDraft(tx, id, r);
      return id;
    }),
    submit: (id: string, actor: Actor = who.author) => uow.run(actor, (tx) => packages.submit(tx, id)),
    sign: async (id: string, actor: Actor, approvalFunction?: string) => {
      const { hash } = await uow.read((d) => packages.manifest(d, id));
      await uow.run(actor, (tx) => packages.sign(tx, { packageId: id, manifestHash: hash, meaning: approvalFunction ? 'approved' : 'reviewed', approvalFunction, confirmation: 'x' }));
    },
    release: (id: string, actor: Actor = who.qual) => uow.run(actor, (tx) => packages.release(tx, id)),
    view: (id: string) => uow.read((d) => packages.view(d, id)),
    status: async (revisionId: string) => (await uow.read((d) => items.revision(d, revisionId))).status,
    links: (dependentRevisionId: string) => uow.read((d) => trace.links(d, { dependentRevisionIds: [dependentRevisionId] })),
    async releaseAll(id: string) {
      await api.submit(id);
      for (const f of (await api.view(id)).requiredApprovals) await api.sign(id, f === 'quality' ? who.qual : who.eng, f);
      await api.release(id);
    },
    async released(type?: string, text?: string) { const d = await api.draft(type, text); await api.releaseAll(await api.pack([d.revisionId])); return d; },
  };
  return { db, uow, items, trace, records, evidence, packages, approvers, who, handlers: { requirement, risk, protocol }, ...api, uuid: randomUUID };
}
