import { sql } from 'drizzle-orm';
import { ControlledContent, DomainError, ensure, findByNumber, revisionLabel, type Db, type EvidenceService, type ItemService, type RecordService, type Tx } from '@qms/kernel';
import { companyProblems, type Company } from '../domain/company.ts';
import { answerProblem, fileProblems, stateOf, type Answer, type Applies, type Around, type Evidence, type EvidenceNow, type LineState, type MarketFile } from '../domain/market-file.ts';
import { proposals } from '../domain/proposals.ts';
import { applicable, requirementProblems, tidyRequirements, type Chosen, type MarketRequirements, type Profile, type Requirement } from '../domain/requirements.ts';
import { companies, marketFileLines, marketFiles, requirementLists, requirements } from '../infrastructure/schema.ts';

export const MARKET_FILE = 'regulatory.market_file', REQUIREMENTS = 'regulatory.requirements', COMPANY = 'regulatory.company';
type Ports = {
  items: ItemService; records: RecordService; evidence: EvidenceService;
  /** The markets that products can be meant for. */ profiles: Profile[];
  /** The markets of a product as it will be once the package is released. */
  chosen: (db: Db, productItemId: string, packageId: string | null) => Promise<Chosen[]>;
  /** The markets that its newest revision names, also while that is a draft. */ planned: (db: Db, productItemId: string) => Promise<Chosen[]>;
};
export type EvidenceInput = { key: string; /** What the person read. Without it, what is in force now. */ version: string | null };
export type AnswerInput = { code: string; applies: Applies; note: string; evidence: EvidenceInput[] };
export type FileInput = { lines: AnswerInput[] };
/** What a person can confirm that they read. */
type Version = { version: string; label: string };
type Checked = EvidenceNow & { choices: Version[] };
/** Records of this context and of one change answer no requirement themselves. */
const cannotShow = /^(regulatory|change|access|ai_work)\./;

/** What each market asks for, and what shows that a product meets it (ADR-034). */
export class Regulatory {
  readonly requirements: ControlledContent<MarketRequirements>;
  readonly files: ControlledContent<MarketFile>;
  readonly companies: ControlledContent<Company>;
  readonly #p: Ports;
  constructor(ports: Ports) {
    this.#p = ports; const { items } = ports;
    this.companies = new ControlledContent<Company>(items, { type: COMPANY, prefix: 'CO', approvalClass: 'settings', table: companies, problems: companyProblems });
    this.requirements = new ControlledContent<MarketRequirements>(items, {
      type: REQUIREMENTS, prefix: 'MR', approvalClass: 'settings', table: requirementLists, normalize: tidyRequirements, rows: { field: 'lines', table: requirements, references: [] },
      problems: (r) => requirementProblems(r, this.#profile(r.market)),
    });
    this.files = new ControlledContent<MarketFile>(items, {
      type: MARKET_FILE, prefix: 'MF', approvalClass: 'market', table: marketFiles, references: [{ field: 'productItemId', type: 'product.product', label: 'product' }], rows: { field: 'lines', table: marketFileLines, references: [] },
      problems: async (f, db, revisionId) => fileProblems(f, await this.#around(db, f, await this.#packageOf(db, revisionId))),
      // A change of a record that shows something must ask whether the file still holds.
      affectedBy: { relation: 'uses as evidence', items: (db, itemId) => this.#using(db, itemId) },
    });
  }
  #profile(market: string): Profile | undefined { return this.#p.profiles.find((p) => p.code === market); }

  /** There is one company, because each company has its own installation (ADR-034). */
  async createCompany(tx: Tx, company: Company) {
    const [existing] = await this.companies.list(tx.db);
    ensure(!existing, `the company already exists as ${existing?.item.key}; start a new revision of it`);
    return this.companies.create(tx, company);
  }
  async company(db: Db): Promise<Company | null> { return ((await this.companies.list(db)).find((c) => c.released)?.released?.content as Company | undefined) ?? null; }

  /** One list for each market. It starts with a proposal that a person must check and complete. */
  async createRequirements(tx: Tx, market: string) {
    await this.#p.items.ensureContributor(tx);
    ensure(this.#profile(market), 'this system does not know that market');
    const existing = (await this.requirements.list(tx.db)).find((r) => ((r.released ?? r.open)?.content as MarketRequirements | undefined)?.market === market);
    ensure(!existing, `the requirements of this market already exist as ${existing?.item.key}; start a new revision of them`);
    return this.requirements.create(tx, { market, checkedAgainst: '', lines: structuredClone(proposals[market] ?? []) });
  }
  async editRequirements(tx: Tx, revisionId: string, content: Omit<MarketRequirements, 'market'>, basedOn: string, reason?: string): Promise<void> {
    await this.#p.items.ensureContributor(tx);
    const { market } = await this.requirements.load(tx.db, revisionId);
    await this.requirements.edit(tx, revisionId, { ...content, market }, basedOn, reason);
  }

  /** Starts the file of a product for one market. Evidence that already answers the same topic for another market is offered at once; a person still decides on every line. */
  async startFile(tx: Tx, productItemId: string, market: string) {
    await this.#p.items.ensureContributor(tx);
    const profile = this.#profile(market); ensure(profile, 'this system does not know that market');
    const existing = (await this.#filesOf(tx.db, productItemId)).find((f) => f.content.market === market);
    ensure(!existing, `the file already exists as ${existing?.key}`);
    const chosen = await this.#chosenNow(tx.db, productItemId, market); ensure(chosen, `the product is not meant for ${profile.name}`, 'MKT-1');
    const list = await this.#requirementsNow(tx.db, market, null); ensure(list, `the requirements for ${profile.name} are not released yet`, 'MKT-4');
    const reusable = await this.#reusable(tx.db, productItemId, market);
    return this.files.create(tx, { productItemId, market, requirementsRevisionId: list.revisionId, lines: applicable(list.lines, chosen).map((r) => ({ code: r.code, applies: '', note: '', evidence: reusable.get(r.topic) ?? [] })) });
  }
  /** Saves the answers, always for the newest released requirements. If the text of a requirement changed, its answer is open again. */
  async editFile(tx: Tx, revisionId: string, input: FileInput, basedOn: string): Promise<void> {
    await this.#p.items.ensureContributor(tx);
    const db = tx.db, before = await this.files.load(db, revisionId), packageId = await this.#packageOf(db, revisionId), chosen = await this.#chosenNow(db, before.productItemId, before.market), list = await this.#requirementsNow(db, before.market, packageId);
    ensure(chosen && list, 'the product is no longer meant for this market, or its requirements are not released');
    const moved = list.revisionId !== before.requirementsRevisionId, old = moved ? (await this.requirements.load(db, before.requirementsRevisionId)).lines : list.lines, lines: Answer[] = [];
    for (const r of applicable(list.lines, chosen)) {
      const given = input.lines.find((l) => l.code === r.code), was = before.lines.find((l) => l.code === r.code), text = old.find((o) => o.code === r.code);
      const changed = moved && JSON.stringify(text) !== JSON.stringify(r), evidence: Evidence[] = [];
      for (const e of given?.evidence ?? []) { const now = await this.#read(db, e, was?.evidence.find((x) => x.key === e.key), packageId); if (!evidence.some((x) => x.id === now.id)) evidence.push(now); }
      lines.push({ code: r.code, applies: changed ? '' : given?.applies ?? '', note: given?.note.trim() ?? '', evidence: evidence.sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true })) });
    }
    await this.files.edit(tx, revisionId, { ...before, requirementsRevisionId: list.revisionId, lines }, basedOn);
  }
  /** MKT-5: what was read before stays as it was read, until a person says that they read a newer version. */
  async #read(db: Db, input: EvidenceInput, before: Evidence | undefined, packageId: string | null): Promise<Evidence> {
    if (before && (input.version === null || input.version === before.version)) return before;
    const target = await findByNumber(db, input.key); ensure(target, `there is no record ${input.key}`);
    if (target.kind === 'item') { const item = await this.#p.items.item(db, target.id); ensure(!cannotShow.test(item.type), `${item.key} cannot be evidence for a requirement`); }
    const choices = await this.#choices(db, target, packageId), chosen = input.version === null ? choices[0] : choices.find((c) => c.version === input.version);
    ensure(choices.length, `${input.key} is withdrawn, cancelled or not finished`);
    ensure(chosen, `${input.key} changed after you opened this page; reload it and read it again`, 'MKT-5');
    return { ...target, key: input.key, ...chosen };
  }
  /** What is in force comes first, then a draft that would replace it. A record counts only as it is now. */
  async #choices(db: Db, { kind, id }: Pick<Evidence, 'kind' | 'id'>, packageId: string | null): Promise<Version[]> {
    if (kind === 'item') {
      const shown = await this.#p.items.shownWith(db, id, packageId), open = await this.#p.items.open(db, id);
      return [...(shown ? [{ version: shown.revisionId, label: shown.label }] : []), ...(open && open.id !== shown?.revisionId ? [{ version: open.id, label: revisionLabel(open.number) }] : [])];
    }
    if ((await this.#p.records.record(db, id)).cancelledAt) return [];
    return [{ version: await this.#p.evidence.evidenceHash(db, id), label: String((await this.#p.records.latest(db, id)).number) }];
  }
  async #check(db: Db, e: Evidence, packageId: string | null): Promise<Checked> {
    const choices = await this.#choices(db, e, packageId), now = choices[0], is = (state: EvidenceNow['state'], problem = ''): Checked => ({ evidence: e, state, problem, choices });
    if (!now) return is('outdated', `${e.key} is no longer in use (MKT-5)`);
    if (e.kind === 'record') {
      if (now.version !== e.version) return is('outdated', `${e.key} changed after it was read (MKT-5)`);
      const { approved, limits } = await this.#p.evidence.status(db, e.id);
      return !approved ? is('not_released', `${e.key} is not approved as evidence (MKT-4)`) : limits.length ? is('not_released', `${e.key}: ${limits.join('; ')} (MKT-4)`) : is('current');
    }
    if (choices.some((c) => c.version === e.version && c !== now)) return is('not_released', `${e.key}, revision ${e.label} is not released yet and is not in this package (MKT-4)`);
    if (now.version !== e.version) return is('outdated', `revision ${e.label} of ${e.key} was read, but ${now.label} is the current one (MKT-5)`);
    return (await this.#p.items.shownWith(db, e.id, packageId))!.inForce ? is('current') : is('not_released', `${e.key} is not released yet (MKT-4)`);
  }

  async #packageOf(db: Db, revisionId: string): Promise<string | null> { return (await this.#p.items.item(db, (await this.#p.items.revision(db, revisionId)).itemId)).heldByPackageId; }
  /** People work on the file for the product as its newest revision describes it. A release checks it against what is then in force. */
  async #chosenNow(db: Db, productItemId: string, market: string): Promise<Chosen | null> {
    return (await this.#p.planned(db, productItemId)).find((c) => c.market === market) ?? null;
  }
  async #requirementsNow(db: Db, market: string, packageId: string | null): Promise<{ itemId: string; key: string; label: string; revisionId: string; lines: Requirement[] } | null> {
    for (const { item } of await this.requirements.list(db)) {
      const shown = await this.#p.items.shownWith(db, item.id, packageId);
      if (!shown?.inForce) continue;
      const content = await this.requirements.load(db, shown.revisionId);
      if (content.market === market) return { itemId: item.id, key: item.key, label: shown.label, revisionId: shown.revisionId, lines: content.lines };
    }
    return null;
  }
  async #around(db: Db, f: MarketFile, packageId: string | null): Promise<Around & { checked: Map<string, Checked> }> {
    const checked = new Map<string, Checked>(), id = (e: Evidence) => `${e.id} ${e.version}`;
    for (const e of f.lines.flatMap((l) => l.evidence)) if (!checked.has(id(e))) checked.set(id(e), await this.#check(db, e, packageId));
    return {
      requirements: await this.#requirementsNow(db, f.market, packageId), chosen: (await this.#p.chosen(db, f.productItemId, packageId)).find((c) => c.market === f.market) ?? null,
      marketName: this.#profile(f.market)?.name ?? f.market, now: (e) => checked.get(id(e))!, checked,
    };
  }
  /** The files of a product as they are now, drafts first. */
  async #filesOf(db: Db, productItemId: string) {
    return (await this.files.list(db)).flatMap(({ item, open, released }) => { const r = open ?? released, content = r?.content as MarketFile | undefined; return r && content?.productItemId === productItemId ? [{ itemId: item.id, key: item.key, revisionId: r.id, label: r.label, status: r.status, released: released !== null, content }] : []; });
  }
  /** Evidence that people accepted for the other markets of a product and that is still current, by topic. */
  async #reusable(db: Db, productItemId: string, market: string): Promise<Map<string, Evidence[]>> {
    const found = new Map<string, Evidence[]>();
    for (const f of await this.#filesOf(db, productItemId)) {
      if (f.content.market === market) continue;
      const { lines } = await this.requirements.load(db, f.content.requirementsRevisionId);
      for (const a of f.content.lines) {
        const topic = lines.find((r) => r.code === a.code)?.topic;
        if (topic && a.applies === 'yes') for (const e of a.evidence) if ((await this.#check(db, e, null)).state === 'current' && !found.get(topic)?.some((x) => x.id === e.id)) found.set(topic, [...(found.get(topic) ?? []), e]);
      }
    }
    return found;
  }
  /** Current files that name this record as evidence. */
  async #using(db: Db, itemId: string): Promise<string[]> {
    const rows = await db.selectDistinct({ id: marketFileLines.revisionId }).from(marketFileLines).where(sql`${marketFileLines.evidence} @> ${JSON.stringify([{ id: itemId }])}::jsonb`), found = new Set<string>();
    for (const { id } of rows) { const r = await this.#p.items.revision(db, id); if (['draft', 'in_review', 'released'].includes(r.status)) found.add(r.itemId); }
    return [...found];
  }

  /** How far each market of a product is. */
  async readiness(db: Db, productItemId: string) {
    const files = await this.#filesOf(db, productItemId), result = [];
    for (const profile of this.#p.profiles) {
      const chosen = await this.#chosenNow(db, productItemId, profile.code), file = files.find((f) => f.content.market === profile.code);
      if (!chosen) continue;
      const list = await this.#requirementsNow(db, profile.code, null), counts: Record<LineState, number> = { open: 0, shown: 0, not_applicable: 0, gap: 0 };
      const around = file && (await this.#around(db, file.content, await this.#packageOf(db, file.revisionId)));
      for (const r of list ? applicable(list.lines, chosen) : []) counts[around ? stateOf(r, file!.content.lines.find((l) => l.code === r.code), around.now) : 'open']++;
      result.push({
        market: profile.code, name: profile.name, path: profile.paths.find((p) => p.deviceClass === chosen.deviceClass && p.route === chosen.route)?.name ?? null, requirements: list && { itemId: list.itemId, key: list.key, label: list.label }, counts,
        file: file ? { itemId: file.itemId, key: file.key, label: file.label, status: file.status, released: file.released, problems: fileProblems(file.content, around!).length } : null,
      });
    }
    return result;
  }

  /** One file with every requirement, what is missing, and what could show it. */
  async view(db: Db, itemId: string) {
    const item = await this.#p.items.item(db, itemId); if (item.type !== MARKET_FILE) throw new DomainError('that is not a market file', { kind: 'not_found' });
    const revision = (await this.#p.items.open(db, itemId)) ?? (await this.#p.items.released(db, itemId)); ensure(revision, `${item.key} was withdrawn`);
    const content = await this.files.load(db, revision.id), around = await this.#around(db, content, item.heldByPackageId), profile = this.#profile(content.market)!, chosen = await this.#chosenNow(db, content.productItemId, content.market);
    const own = await this.requirements.load(db, content.requirementsRevisionId), list = around.requirements ?? { revisionId: content.requirementsRevisionId, lines: own.lines }, elsewhere = await this.#reusable(db, content.productItemId, content.market);
    const newer = list.revisionId !== content.requirementsRevisionId, rows = (chosen ? applicable(list.lines, chosen) : []).map((r) => {
      const a = content.lines.find((l) => l.code === r.code);
      return {
        requirement: r, applies: a?.applies ?? ('' as Applies), note: a?.note ?? '', state: stateOf(r, a, around.now), problem: answerProblem(r, a, around.now), changed: newer && JSON.stringify(own.lines.find((o) => o.code === r.code)) !== JSON.stringify(r),
        evidence: (a?.evidence ?? []).map((e) => { const c = around.checked.get(`${e.id} ${e.version}`)!; return { ...e, state: c.state, problem: c.problem, choices: c.choices.filter((x) => x.version !== e.version) }; }),
        elsewhere: (elsewhere.get(r.topic) ?? []).filter((e) => !a?.evidence.some((x) => x.id === e.id)),
      };
    });
    return {
      item, revision: { id: revision.id, label: revisionLabel(revision.number), status: revision.status, contentHash: revision.contentHash }, productItemId: content.productItemId, market: { code: profile.code, name: profile.name, law: profile.law },
      path: chosen && (profile.paths.find((p) => p.deviceClass === chosen.deviceClass && p.route === chosen.route)?.name ?? null), newRequirements: newer, rows, problems: revision.status === 'released' ? [] : await this.files.releaseProblems(db, revision.id),
    };
  }
}
