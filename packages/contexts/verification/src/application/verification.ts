import {
  checkFiles, ControlledContent, DomainError, ensure, RecordContent, revisionLabel, type ApprovalPolicy, type Db, type EvidenceService, type Fact, type ItemService, type QualityRecord, type RecordService, type Reference, type TraceService, type Tx, userId,
} from '@qms/kernel';
import { CHECKS, deviationProblems, failuresUndone, needs, needText, outcome, passProblems, protocolProblems, testProblems, unexplained, type Outcome } from '../domain/rules.ts';
import type { Check, Deviation, DeviationEntries, Protocol, Test, TestEntries } from '../domain/types.ts';
import { deviations, protocols, tests } from '../infrastructure/schema.ts';

export const TEST = 'verification.test', DEVIATION = 'verification.deviation';
const OUTPUT = 'design.output';
const product: Reference = { field: 'productItemId', type: 'product.product', label: 'product' };

export type Requirements = (db: Db, itemType: string, revisionId: string) => Promise<Pick<Check, 'statement' | 'criterion' | 'lower' | 'upper' | 'unit'> | null>;
/** Supplied by the Change context: why this draft may not be tested yet, or null. */
export type TestGate = (db: Db, itemId: string, revisionId: string) => Promise<string | null>;
type Known = { record: QualityRecord; content: Test; complete: boolean };

export class Verification {
  readonly protocols: ControlledContent<Protocol>;
  readonly #tests = new RecordContent<Test>(tests);
  readonly #deviations = new RecordContent<Deviation>(deviations);
  readonly #items: ItemService;
  readonly #trace: TraceService;
  readonly #records: RecordService;
  readonly #evidence: EvidenceService;
  readonly #policy: ApprovalPolicy;
  readonly #requirements: Requirements;
  readonly #mayTest: TestGate;

  constructor(services: { items: ItemService; trace: TraceService; records: RecordService; evidence: EvidenceService; policy: ApprovalPolicy; requirements: Requirements; mayTest?: TestGate }) {
    this.#items = services.items; this.#trace = services.trace; this.#records = services.records; this.#evidence = services.evidence; this.#policy = services.policy; this.#requirements = services.requirements; this.#mayTest = services.mayTest ?? (async () => null);
    this.protocols = new ControlledContent(services.items, {
      type: 'verification.protocol', prefix: 'PT', approvalClass: 'protocol', table: protocols, wording: ['title', 'method', 'sampleRationale'], references: [product],
      affectedBy: { relation: 'was used to test', items: async (db, itemId) => (await this.#known(db)).filter((t) => !t.record.cancelledAt && t.content.outputItemId === itemId).map((t) => t.content.protocolItemId) },
      problems: async (p, db, revisionId) => protocolProblems(p, (await this.#checkLinks(db, revisionId)).length),
    });
    services.records.register({
      type: TEST, meaning: 'performed', writtenBy: ['tester'],
      loadContent: (db, id) => this.#tests.load(db, id), preload: (db, ids) => this.#tests.preload(db, ids), copyContent: (tx, from, to) => this.#tests.copy(tx, from, to), files: async (db, id) => (await this.#tests.load(db, id)).fileIds,
      mayWrite: async (db, id, user) => { if ((await this.#tests.load(db, id)).testerId !== user) throw new DomainError('only the tester records and corrects this test', { kind: 'forbidden' }); },
      mayCancel: async (db, id) => { const t = await this.#tests.load(db, id); ensure(outcome(t) !== 'failed' && t.changedFailures.length === 0, 'this test has a recorded failure, so it must be finished', 'TST-3'); },
      completionProblems: async (db, id) => { const t = await this.#tests.load(db, id); return [...testProblems(t, new Date().toISOString().slice(0, 10)), ...(await this.#correctionProblems(db, id, t))]; },
      signer: async (db, id, user) => { if ((await this.#tests.load(db, id)).testerId !== user) throw new DomainError('only the tester signs this test', { kind: 'forbidden' }); return { actingFor: null }; },
      isComplete: async () => true,
      facts: (db, id) => this.#testFacts(db, id),
      evidence: {
        related: async (db, id) => (await this.#deviationsOf(db, id)).map((d) => d.record.id),
        problems: (db, id) => this.#unexplained(db, id),
        performers: async (db, id) => [(await this.#test(db, id)).content.testerId],
        limits: (db, id) => this.#limits(db, id),
        madeWith: async (db, id) => {
          const { content: t } = await this.#test(db, id), protocol = await this.#items.revision(db, t.protocolRevisionId);
          return [{ revisionId: t.outputRevisionId, hash: t.outputHash }, { revisionId: protocol.id, hash: protocol.contentHash }, ...t.checks.map((c) => ({ revisionId: c.revisionId, hash: c.hash }))];
        },
        replaced: async (db, id) => {
          const { record, content: t } = await this.#test(db, id);
          return (await this.#known(db)).some((o) => o.complete && !o.record.cancelledAt && o.record.createdAt > record.createdAt && o.content.protocolItemId === t.protocolItemId && o.content.outputItemId === t.outputItemId);
        },
      },
    });
    services.records.register({
      type: DEVIATION, meaning: 'closed', writtenBy: ['contributor', 'tester'],
      loadContent: (db, id) => this.#deviations.load(db, id), preload: (db, ids) => this.#deviations.preload(db, ids), copyContent: (tx, from, to) => this.#deviations.copy(tx, from, to), files: async (db, id) => (await this.#deviations.load(db, id)).fileIds,
      completionProblems: async (db, id) => {
        const d = await this.#deviations.load(db, id), t = await this.#test(db, d.testId), problems = deviationProblems(d);
        if (!t.complete) problems.push(`${t.record.key} must be signed by its tester first`);
        if (needs(t.content).some((n) => !d.covers.includes(n))) problems.push(`${t.record.key} changed since this deviation was saved; read it again and save the deviation`);
        return problems;
      },
      signer: async (db, id, user) => {
        const t = await this.#test(db, (await this.#deviations.load(db, id)).testId);
        if (t.content.testerId === user) throw new DomainError('the tester cannot close a deviation on their own test', { kind: 'forbidden', rule: 'TST-3' });
        const eligible = await this.#policy.eligibility(db, user, 'quality');
        if (!eligible) throw new DomainError('only a Quality approver can close a deviation', { kind: 'forbidden' });
        return eligible;
      },
      isComplete: async () => true,
      facts: async (db, id) => { const d = await this.#deviations.load(db, id); return [{ label: 'Test', value: (await this.#records.record(db, d.testId)).key }, { label: 'Explains', value: d.covers.map(needText).join(', ') || 'Another departure from the protocol' }]; },
    });
  }

  /** TST-1, TST-2: fixes the protocol, its requirements and the tested item for good. */
  async startTest(tx: Tx, input: { protocolItemId: string; outputRevisionId: string }) {
    await this.#records.ensureWriter(tx, TEST);
    const protocol = await this.#items.item(tx.db, input.protocolItemId), revision = await this.#items.released(tx.db, protocol.id);
    ensure(protocol.type === this.protocols.type, `${protocol.key} is not a protocol`, 'TST-1');
    ensure(revision, `${protocol.key} has no released revision, so no test can start`, 'TST-1');
    const links = await this.#checkLinks(tx.db, revision.id), outdated = links.filter((l) => l.state === 'suspect');
    ensure(outdated.length === 0, `${protocol.key} has not been checked against the latest ${outdated.map((l) => l.upstreamKey).join(', ')}`, 'TST-1');
    const output = await this.#items.revision(tx.db, input.outputRevisionId), outputItem = await this.#items.item(tx.db, output.itemId);
    ensure(outputItem.type === OUTPUT && ['draft', 'in_review', 'released'].includes(output.status), 'choose a current design output as the tested item', 'TST-2');
    const waiting = await this.#mayTest(tx.db, outputItem.id, output.id);
    ensure(waiting === null, waiting ?? '', 'CHG-8');

    const checks: Check[] = [];
    for (const l of links) checks.push({ itemId: l.upstreamItemId, key: l.upstreamKey, ...l.lastAssessment!, ...(await this.#requirement(tx.db, l.upstreamItemId, l.lastAssessment!.revisionId)) });
    const { sampleSize } = await this.protocols.load(tx.db, revision.id);
    const retestOfId = await this.#earlierFailure(tx.db, protocol.id, outputItem.id);
    return this.#records.create(tx, { type: TEST, prefix: 'TR' }, (versionId) => this.#tests.insert(tx, versionId, {
      protocolItemId: protocol.id, protocolRevisionId: revision.id, protocolLabel: `${protocol.key} ${revisionLabel(revision.number)}`, checks,
      outputItemId: outputItem.id, outputRevisionId: output.id, outputLabel: `${outputItem.key} ${revisionLabel(output.number)}`, outputHash: output.contentHash, retestOfId, testerId: userId(tx),
      testedOn: null, samples: '', equipment: [], notes: '', fileIds: [], changedFailures: [],
      results: Array.from({ length: sampleSize! }, (_, i) => ({ sample: String(i + 1), entries: checks.map(() => ({ value: null, observation: '', result: '' as const })) })),
    }));
  }
  async recordTest(tx: Tx, versionId: string, entries: TestEntries, basedOn: string, reason?: string): Promise<void> {
    await this.#records.ensureWriter(tx, TEST);
    const before = await this.#testContent(tx.db, versionId);
    ensure(entries.results.length === before.results.length && entries.results.every((s) => s.entries.length === before.checks.length), 'the results do not fit the protocol');
    const refused = passProblems(entries, before.checks);
    ensure(refused.length === 0, refused.join('; '), 'TST-4');
    await checkFiles(tx.db, entries.fileIds);
    const undone = failuresUndone(before, entries), changedFailures = [...before.changedFailures];
    if (undone.length) {
      const problems = await this.#correctionProblems(tx.db, versionId, { ...before, ...entries });
      ensure(problems.length === 0, problems.join('; '), 'TST-3');
      ensure(reason?.trim(), `give a reason for changing a recorded failure: ${undone.join('; ')}`, 'TST-3');
      changedFailures.push(...undone.map((u) => `${u}. Reason: ${reason!.trim()}`));
    }
    await this.#records.edit(tx, versionId, basedOn, () => this.#tests.update(tx, versionId, { ...entries, changedFailures }), reason);
  }

  async openDeviation(tx: Tx, input: DeviationEntries & { testId: string }) {
    await this.#records.ensureWriter(tx, DEVIATION);
    const { record, content } = await this.#test(tx.db, input.testId);
    ensure(!record.cancelledAt, `${record.key} was cancelled`);
    await checkFiles(tx.db, input.fileIds);
    return this.#records.create(tx, { type: DEVIATION, prefix: 'DV' }, (versionId) => this.#deviations.insert(tx, versionId, { ...input, covers: needs(content) }));
  }
  async editDeviation(tx: Tx, versionId: string, entries: DeviationEntries, basedOn: string): Promise<void> {
    await this.#records.ensureWriter(tx, DEVIATION);
    await this.#ensureType(tx.db, versionId, DEVIATION);
    const { testId } = await this.#deviations.load(tx.db, versionId);
    await checkFiles(tx.db, entries.fileIds);
    await this.#records.edit(tx, versionId, basedOn, async () => this.#deviations.update(tx, versionId, { ...entries, covers: needs((await this.#test(tx.db, testId)).content) }));
  }

  async coverage(db: Db, itemIds?: Set<string>) {
    const result: { itemId: string; testId: string; key: string; outcome: Outcome; signed: boolean; approved: boolean; usable: boolean; testedHash: string }[] = [];
    for (const t of await this.#known(db)) {
      if (t.record.cancelledAt || (itemIds && !t.content.checks.some((c) => itemIds.has(c.itemId)))) continue;
      const approved = await this.#evidence.approved(db, t.record.id), usable = approved && (await this.#limits(db, t.record.id)).length === 0;
      for (const c of t.content.checks) result.push({ itemId: c.itemId, testId: t.record.id, key: t.record.key, outcome: outcome(t.content), signed: t.complete, approved, usable, testedHash: c.hash });
    }
    return result;
  }

  async testsFor(db: Db, protocolItemIds: Set<string>) {
    const result: { key: string; protocolItemId: string; protocolLabel: string; outputItemId: string; outputLabel: string; outcome: Outcome; signed: boolean; approved: boolean; usable: boolean; checks: { key: string }[] }[] = [];
    for (const t of await this.#known(db)) {
      if (t.record.cancelledAt || !protocolItemIds.has(t.content.protocolItemId)) continue;
      const approved = await this.#evidence.approved(db, t.record.id), usable = approved && (await this.#limits(db, t.record.id)).length === 0;
      result.push({
        key: t.record.key,
        protocolItemId: t.content.protocolItemId,
        protocolLabel: t.content.protocolLabel,
        outputItemId: t.content.outputItemId,
        outputLabel: t.content.outputLabel,
        outcome: outcome(t.content),
        signed: t.complete,
        approved,
        usable,
        checks: t.content.checks.map((c) => ({ key: c.key })),
      });
    }
    return result;
  }

  async #checkLinks(db: Db, revisionId: string) { return (await this.#trace.links(db, { dependentRevisionIds: [revisionId] })).filter((l) => l.type === CHECKS); }
  async #requirement(db: Db, itemId: string, revisionId: string) {
    const item = await this.#items.item(db, itemId), requirement = await this.#requirements(db, item.type, revisionId);
    ensure(requirement, `${item.key} is not a design input or user need`);
    return requirement;
  }
  async #ensureType(db: Db, versionId: string, type: string) { ensure((await this.#records.record(db, (await this.#records.version(db, versionId)).recordId)).type === type, 'that is a different kind of record'); }
  async #testContent(db: Db, versionId: string): Promise<Test> { await this.#ensureType(db, versionId, TEST); return this.#tests.load(db, versionId); }
  async #test(db: Db, recordId: string): Promise<Known> {
    const record = await this.#records.record(db, recordId), version = await this.#records.latest(db, recordId);
    ensure(record.type === TEST, `${record.key} is not a test`);
    return { record, content: await this.#tests.load(db, version.id), complete: version.status === 'complete' };
  }
  async #known(db: Db): Promise<Known[]> { return (await this.#records.contents(db, TEST)).map((t) => ({ record: t.record, content: t.content as unknown as Test, complete: t.version.status === 'complete' })); }
  async #deviationsOf(db: Db, testId: string) {
    const all: { record: QualityRecord; content: Deviation; complete: boolean }[] = [];
    for (const { record, version, content: stored } of await this.#records.contents(db, DEVIATION)) {
      const content = stored as unknown as Deviation;
      if (content.testId === testId && !record.cancelledAt) all.push({ record, content, complete: version.status === 'complete' });
    }
    return all;
  }

  /** TST-3: a failure in a signed version stays a failure in every later one. */
  async #correctionProblems(db: Db, versionId: string, now: Test): Promise<string[]> {
    const signed = await this.#records.lastComplete(db, (await this.#records.version(db, versionId)).recordId);
    return signed ? failuresUndone(await this.#tests.load(db, signed.id), now).map((u) => `${u}; a signed failure stays failed (TST-3)`) : [];
  }
  async #unexplained(db: Db, testId: string): Promise<string[]> {
    const closed = (await this.#deviationsOf(db, testId)).filter((d) => d.complete).map((d) => d.content);
    return unexplained((await this.#test(db, testId)).content, closed).map((n) => `${needText(n)}, so it needs a closed deviation${n === 'calibration' ? '' : ' (TST-3)'}`);
  }
  /** Tests of the same protocol on the same item that did not pass and were not repeated since. */
  async #openFailures(db: Db, protocolItemId: string, outputItemId: string): Promise<Known[]> {
    const all = (await this.#known(db)).filter((t) => !t.record.cancelledAt && t.content.protocolItemId === protocolItemId && t.content.outputItemId === outputItemId);
    const repeated = new Set(all.filter((t) => t.complete).map((t) => t.content.retestOfId));
    return all.filter((t) => (outcome(t.content) === 'failed' || (t.complete && outcome(t.content) === 'incomplete')) && !repeated.has(t.record.id));
  }
  /** TST-3: every earlier failure needs its closed deviation before the test is repeated. Returns the test being repeated. */
  async #earlierFailure(db: Db, protocolItemId: string, outputItemId: string): Promise<string | null> {
    const failures = await this.#openFailures(db, protocolItemId, outputItemId);
    for (const f of failures) {
      ensure(f.complete, `${f.record.key} failed and must be finished first`, 'TST-3');
      const problems = await this.#unexplained(db, f.record.id);
      ensure(problems.length === 0, `${f.record.key} cannot be repeated yet: ${problems.join('; ')}`, 'TST-3');
    }
    return failures.at(-1)?.record.id ?? null;
  }
  /** Why an approved test still cannot support a conclusion. */
  async #limits(db: Db, testId: string): Promise<string[]> {
    const { record, content } = await this.#test(db, testId), result = outcome(content), limits: string[] = [];
    if (result !== 'passed') limits.push(result === 'failed' ? 'it failed' : 'it is incomplete');
    if ((await this.#deviationsOf(db, testId)).some((d) => d.complete && ['retest', 'design_change'].includes(d.content.disposition)) && result === 'passed') limits.push('a deviation decided that its results cannot be used');
    for (const f of await this.#openFailures(db, content.protocolItemId, content.outputItemId)) if (f.record.id !== testId && f.record.createdAt > record.createdAt) limits.push(`the same test failed later in ${f.record.key}`);
    return limits;
  }
  async #testFacts(db: Db, versionId: string): Promise<Fact[]> {
    const { recordId } = await this.#records.version(db, versionId), t = await this.#tests.load(db, versionId);
    const facts: Fact[] = [{ label: 'Overall result', value: { passed: 'Passed', failed: 'Failed', incomplete: 'Not complete' }[outcome(t)] }];
    const tested = await this.#items.revision(db, t.outputRevisionId), released = await this.#items.released(db, t.outputItemId);
    if (tested.contentHash !== t.outputHash || (released && released.id !== tested.id && released.number > tested.number)) facts.push({ label: 'Tested item', value: `${t.outputLabel} has changed since this test` });
    if (t.retestOfId) facts.push({ label: 'Repeats', value: (await this.#records.record(db, t.retestOfId)).key });
    const found = await this.#deviationsOf(db, recordId);
    if (found.length) facts.push({ label: 'Deviations', value: found.map((d) => `${d.record.key} ${d.complete ? 'closed' : 'open'}`).join(', ') });
    const others = (await this.#known(db)).filter((o) => o.record.id !== recordId && o.content.protocolItemId === t.protocolItemId);
    if (others.length) facts.push({ label: 'Other tests of this protocol', value: others.map((o) => `${o.record.key} on ${o.content.outputLabel}: ${o.record.cancelledAt ? `cancelled, ${o.record.cancelReason}` : o.complete ? outcome(o.content) : 'not signed'}`).join('\n') });
    return facts;
  }
}
