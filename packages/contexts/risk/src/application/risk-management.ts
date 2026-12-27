import { eq } from 'drizzle-orm';
import { afterRelease, checkFiles, ControlledContent, ensure, oldRatingsIn, revisionLabel, sourcesOf, type Content, type ContentRevision, type Db, type EvidenceService, type Fact, type Item, type ItemService, type LinkView, type Reference, type TraceService, type Tx } from '@qms/kernel';
import { fitTables, planProblems, type Evaluation, type Rating } from '../domain/plan.ts';
import { controlProblems, EVALUATED_UNDER, evaluations, fmeaProblems, hazardProblems, initialRating, lineProblems, REDUCED_BY, residualRating } from '../domain/records.ts';
import { CONCLUDES_ON, conclusionProblems, CONSIDERS, evaluationProblems, notConsidered, openControls, SHOWN_BY, uncovered, type RiskOverview } from '../domain/conclusions.ts';
import { described, mappedRatings, mappingProblems, named, resolve, type OldRating, type RatingMapping } from '../domain/rating-mapping.ts';
import type { ControlConclusion, Fmea, FmeaLine, Hazard, RiskControl, RiskEvaluation, RiskPlan } from '../domain/types.ts';
import { controlConclusions, fmeaLines, fmeas, hazards, ratingMappings, riskControls, riskEvaluations, riskPlans } from '../infrastructure/schema.ts';

const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);
const product: Reference = { field: 'productItemId', type: 'product.product', label: 'product' };

/** Without a Risk Plan revision, the one in force is used. */
export type MappingInput = Omit<RatingMapping, 'riskPlanRevisionId'> & { riskPlanRevisionId: string | null };

export class RiskManagement {
  readonly plans: ControlledContent<RiskPlan>;
  readonly hazards: ControlledContent<Hazard>;
  readonly fmeas: ControlledContent<Fmea>;
  readonly lines: ControlledContent<FmeaLine>;
  readonly controls: ControlledContent<RiskControl>;
  readonly conclusions: ControlledContent<ControlConclusion>;
  readonly evaluations: ControlledContent<RiskEvaluation>;
  readonly mappings: ControlledContent<RatingMapping>;
  readonly #items: ItemService;
  readonly #trace: TraceService;
  readonly #evidence: EvidenceService;

  constructor(items: ItemService, trace: TraceService, evidence: EvidenceService) {
    this.#items = items; this.#trace = trace; this.#evidence = evidence;
    this.plans = new ControlledContent(items, {
      type: 'risk.plan', prefix: 'RP', approvalClass: 'risk_plan', table: riskPlans, wording: ['scope', 'reviewNeeds'], references: [product], normalize: fitTables,
      problems: async (plan, db, revisionId) => [...planProblems(plan), ...(await this.#linesNotCoveredBy(db, plan, revisionId))],
    });
    this.hazards = new ControlledContent(items, {
      type: 'risk.hazard', prefix: 'HZ', approvalClass: 'risk', table: hazards, wording: ['name', 'description', 'rationale'], references: [product],
      problems: async (h, db, revisionId) => [...hazardProblems(h, await this.#linesNaming(db, revisionId)), ...(await this.#unevaluated(db, h.productItemId, revisionId))],
      facts: async (_, db, revisionId) => [{ label: 'FMEA lines', value: (await this.#linesNaming(db, revisionId)).join(', ') || 'None yet' }],
    });
    this.fmeas = new ControlledContent(items, { type: 'risk.fmea', prefix: 'FM', approvalClass: 'risk', table: fmeas, wording: ['name', 'scope'], references: [product], problems: fmeaProblems });
    this.controls = new ControlledContent(items, { type: 'risk.control', prefix: 'RC', approvalClass: 'risk', table: riskControls, wording: ['description', 'newHazardsAssessment'], references: [product], problems: controlProblems });
    this.lines = new ControlledContent(items, {
      type: 'risk.fmea_line', prefix: 'FL', approvalClass: 'risk', table: fmeaLines, wording: ['functionOrStep', 'trigger', 'cause', 'hazardousSituation', 'harm', 'classificationRationale', 'furtherReduction', 'benefitRisk'],
      references: [{ field: 'fmeaItemId', type: 'risk.fmea', label: 'FMEA' }, { field: 'hazardItemId', type: 'risk.hazard', label: 'hazard' }],
      problems: (line, db, revisionId) => this.#lineProblems(db, line, revisionId),
      facts: (line, db, revisionId) => this.#lineFacts(db, line, revisionId),
    });
    this.conclusions = new ControlledContent(items, {
      type: 'risk.control_conclusion', prefix: 'CC', approvalClass: 'risk', table: controlConclusions, wording: ['rationale'], files: (c) => c.fileIds,
      problems: (c, db, revisionId) => this.#conclusionProblems(db, c, revisionId),
      facts: async (c, db, revisionId) => [{ label: 'Concludes on', value: (await this.#conclusionLinks(db, revisionId)).control?.upstreamKey ?? 'No control linked yet' }],
    });
    this.evaluations = new ControlledContent(items, {
      type: 'risk.evaluation', prefix: 'RE', approvalClass: 'risk', table: riskEvaluations, wording: ['rationale'], references: [product],
      problems: async (e, db, revisionId) => evaluationProblems(e, await this.#overview(db, e.productItemId, revisionId)),
      facts: async (e, db, revisionId) => this.#evaluationFacts(await this.#overview(db, e.productItemId, revisionId)),
    });
    // The class of the Risk Plan, so the Risk Owner approves every revision, whatever the package (RSK-9).
    this.mappings = new ControlledContent(items, {
      type: 'risk.rating_mapping', prefix: 'RM', approvalClass: 'risk_plan', table: ratingMappings, wording: ['rationale'], references: [{ field: 'fmeaItemId', type: 'risk.fmea', label: 'FMEA' }],
      problems: (m, db, revisionId) => this.#mappingProblems(db, m, revisionId), facts: (m, db) => this.#mappingFacts(db, m),
    });
  }

  /** A product has one Risk Plan, so every line is judged by the same criteria. */
  async createPlan(tx: Tx, plan: RiskPlan) {
    const existing = (await this.plans.list(tx.db)).find((p) => ((p.open ?? p.released)!.content as RiskPlan).productItemId === plan.productItemId);
    ensure(!existing, `this product already has a Risk Plan, ${existing?.item.key}`);
    return this.plans.create(tx, plan);
  }

  async createEvaluation(tx: Tx, evaluation: RiskEvaluation) {
    const existing = (await this.evaluations.list(tx.db)).find((e) => ((e.open ?? e.released)!.content as RiskEvaluation).productItemId === evaluation.productItemId);
    ensure(!existing, `this product already has an overall evaluation, ${existing?.item.key}`);
    return this.evaluations.create(tx, evaluation);
  }
  /** An FMEA has one mapping. It is always made for the Risk Plan revision in force, and that must be the one the person saw. */
  async createMapping(tx: Tx, m: MappingInput) {
    await this.#items.ensureContributor(tx);
    const existing = (await this.mappings.list(tx.db)).find((x) => ((x.open ?? x.released)!.content as RatingMapping).fmeaItemId === m.fmeaItemId);
    ensure(!existing, `this FMEA already has a rating mapping, ${existing?.item.key}`);
    return this.mappings.create(tx, await this.#forPlanInForce(tx.db, m));
  }
  async editMapping(tx: Tx, revisionId: string, m: MappingInput, basedOn: string, reason?: string) {
    await this.#items.ensureContributor(tx);
    const { itemId } = await this.#items.revision(tx.db, revisionId), item = await this.#items.item(tx.db, itemId);
    ensure(item.type === this.mappings.type, `${item.key} is not a rating mapping`);
    ensure((await this.mappings.load(tx.db, revisionId)).fmeaItemId === m.fmeaItemId, 'a rating mapping stays with its FMEA');
    await this.mappings.edit(tx, revisionId, await this.#forPlanInForce(tx.db, m), basedOn, reason);
  }
  /** The different old severity and occurrence ratings of an FMEA, exactly as written, and how many lines have each. */
  async oldRatings(db: Db, fmeaItemId: string): Promise<(OldRating & { lines: number })[]> {
    const found = new Map<string, OldRating & { lines: number }>();
    for (const r of await oldRatingsIn(db, fmeaItemId)) for (const rating of mappedRatings) {
      const old = r[rating], key = JSON.stringify([rating, old]);
      if (old) found.set(key, { rating, old, lines: (found.get(key)?.lines ?? 0) + 1 });
    }
    return [...found.values()].sort((a, b) => mappedRatings.indexOf(a.rating) - mappedRatings.indexOf(b.rating));
  }
  async createConclusion(tx: Tx, c: ControlConclusion) { await checkFiles(tx.db, c.fileIds); return this.conclusions.create(tx, c); }
  async editConclusion(tx: Tx, revisionId: string, c: ControlConclusion, basedOn: string, reason?: string) { await checkFiles(tx.db, c.fileIds); await this.conclusions.edit(tx, revisionId, c, basedOn, reason); }

  /** A person states that they considered every current risk. Each one becomes a link, so a later change makes the evaluation suspect. */
  async consider(tx: Tx, revisionId: string, rationale: string): Promise<number> {
    await this.#items.ensureContributor(tx);
    const { itemId } = await this.#items.revision(tx.db, revisionId), item = await this.#items.item(tx.db, itemId);
    ensure(item.type === this.evaluations.type, `${item.key} is not an overall evaluation`);
    const overview = await this.#overview(tx.db, (await this.evaluations.load(tx.db, revisionId)).productItemId, revisionId);
    const links = (await this.#trace.links(tx.db, { dependentRevisionIds: [revisionId] })).filter((l) => l.type === CONSIDERS);
    for (const l of links) if (!overview.toConsider.some((r) => r.itemId === l.upstreamItemId)) await this.#trace.unlink(tx, l.id, 'no longer a current risk record');
    for (const r of overview.toConsider) {
      const link = links.find((l) => l.upstreamItemId === r.itemId);
      if (link) await this.#trace.assess(tx, { linkId: link.id, upstreamRevisionId: r.revisionId, rationale });
      else await this.#trace.link(tx, { type: CONSIDERS, dependentRevisionId: revisionId, upstreamRevisionId: r.revisionId, rationale });
    }
    return overview.toConsider.length;
  }

  async #conclusionLinks(db: Db, revisionId: string) {
    const links = await this.#trace.links(db, { dependentRevisionIds: [revisionId] });
    return { all: links, control: links.find((l) => l.type === CONCLUDES_ON), controls: links.filter((l) => l.type === CONCLUDES_ON), outputs: links.filter((l) => l.type === SHOWN_BY) };
  }
  async #conclusionProblems(db: Db, c: ControlConclusion, revisionId: string): Promise<string[]> {
    const links = await this.#conclusionLinks(db, revisionId), tests = await this.#evidence.links(db, { dependentRevisionIds: [revisionId] });
    const problems = conclusionProblems(c, { controls: links.controls.length, outputs: links.outputs.length, tests: tests.length });
    for (const l of links.all) if (!(await this.#items.inForceWith(db, l.upstreamItemId, revisionId))) problems.push(`${l.upstreamKey} is neither released nor in this package`);
    if (links.control) {
      const { itemId } = await this.#items.revision(db, revisionId);
      for (const other of await this.conclusions.list(db)) {
        const r = (other.open ?? other.released)!;
        if (other.item.id !== itemId && (r.content as ControlConclusion).aspect === c.aspect && (await this.#conclusionLinks(db, r.id)).control?.upstreamItemId === links.control.upstreamItemId) problems.push(`${other.item.key} already concludes on this for ${links.control.upstreamKey}`);
      }
    }
    return problems;
  }

  /** Everything the overall evaluation rests on, as it will be once the evaluation is released. */
  async #overview(db: Db, productItemId: string, evaluationRevisionId: string): Promise<RiskOverview> {
    const own = await this.#items.item(db, (await this.#items.revision(db, evaluationRevisionId)).itemId);
    type Row = { item: Item; revision: ContentRevision; inForce: boolean };
    const pick = (rows: { item: Item; open: ContentRevision | null; released: ContentRevision | null }[]): Row[] => rows.flatMap((r) => { const after = afterRelease(r, own.heldByPackageId); return after ? [{ item: r.item, ...after }] : []; });
    const content = <C>(r: Row) => r.revision.content as C;
    const ofProduct = (rows: Row[]) => rows.filter((r) => content<{ productItemId: string }>(r).productItemId === productItemId);
    const fmeaIds = new Set(ofProduct(pick(await this.fmeas.list(db))).map((r) => r.item.id)), controlRows = ofProduct(pick(await this.controls.list(db)));
    const hazardRows = ofProduct(pick(await this.hazards.list(db)));
    const lineRows = pick(await this.lines.list(db)).filter((r) => fmeaIds.has(content<FmeaLine>(r).fmeaItemId) && content<FmeaLine>(r).classification === 'safety');
    const planRows = ofProduct(pick(await this.plans.list(db)));

    const lines: RiskOverview['lines'] = [];
    for (const r of lineRows) {
      const links = await this.#trace.links(db, { dependentRevisionIds: [r.revision.id] }), plan = await this.#planOf(db, links.filter((l) => l.type === EVALUATED_UNDER));
      lines.push({ key: r.item.key, inForce: r.inForce, hazardItemId: content<FmeaLine>(r).hazardItemId, controlItemIds: links.filter((l) => l.type === REDUCED_BY).map((l) => l.upstreamItemId), acceptable: plan ? evaluations(content<FmeaLine>(r), plan).residual?.result === 'acceptable' : false });
    }
    const conclusionRows: Row[] = [], conclusions: RiskOverview['conclusions'] = [];
    for (const r of pick(await this.conclusions.list(db))) {
      const links = await this.#conclusionLinks(db, r.revision.id), control = links.control;
      if (!control || !controlRows.some((c) => c.item.id === control.upstreamItemId)) continue;
      const evidence = await this.#evidence.links(db, { dependentRevisionIds: [r.revision.id] }), c = content<ControlConclusion>(r);
      const sound = links.all.every((l) => l.state !== 'suspect') && evidence.every((l) => l.state === 'current');
      if (r.inForce) conclusionRows.push(r);
      conclusions.push({ key: r.item.key, controlItemId: control.upstreamItemId, aspect: c.aspect, result: c.result, inForce: r.inForce, sound });
    }
    const considered = (await this.#trace.links(db, { dependentRevisionIds: [evaluationRevisionId] })).filter((l) => l.type === CONSIDERS);
    const toConsider = [...planRows, ...hazardRows, ...lineRows, ...conclusionRows].map((r) => ({ itemId: r.item.id, key: r.item.key, revisionId: r.revision.id, hash: r.revision.contentHash }));
    return {
      hazards: hazardRows.map((r) => ({ itemId: r.item.id, key: r.item.key, applies: content<Hazard>(r).applicability === 'applies', inForce: r.inForce })),
      lines, controls: controlRows.map((r) => ({ itemId: r.item.id, key: r.item.key })), conclusions, plans: planRows.filter((r) => r.inForce).length, toConsider,
      considered: considered.map((l) => ({ itemId: l.upstreamItemId, key: l.upstreamKey, hash: l.lastAssessment?.hash ?? '' })),
    };
  }
  /** Inputs and gaps only. The conclusion is a person's (RSK-6). */
  #evaluationFacts(o: RiskOverview): Fact[] {
    const list = (keys: string[]) => keys.join(', ') || 'None';
    return [
      { label: 'Hazards', value: `${o.hazards.filter((h) => h.applies).length} apply, ${o.hazards.filter((h) => !h.applies).length} do not` },
      { label: 'Safety lines', value: String(o.lines.length) },
      { label: 'Residual risk not acceptable', value: list(o.lines.filter((l) => !l.acceptable).map((l) => l.key)) },
      { label: 'Hazards without a safety line', value: list(uncovered(o)) },
      { label: 'Controls not fully concluded', value: list([...new Set(openControls(o).map((c) => c.key))]) },
      { label: 'Not considered yet', value: list(notConsidered(o)) },
    ];
  }

  /** RSK-8: a released overall evaluation is updated together with any hazard or safety line it has not considered. */
  async #unevaluated(db: Db, productItemId: string, revisionId: string): Promise<string[]> {
    const item = await this.#items.item(db, (await this.#items.revision(db, revisionId)).itemId), problems: string[] = [];
    for (const e of await this.evaluations.list(db)) {
      if (!e.released || (e.released.content as RiskEvaluation).productItemId !== productItemId) continue;
      const considered = (await this.#trace.links(db, { dependentRevisionIds: [e.released.id] })).some((l) => l.type === CONSIDERS && l.upstreamItemId === item.id);
      const together = e.open !== null && e.item.heldByPackageId !== null && e.item.heldByPackageId === item.heldByPackageId;
      if (!considered && !together) problems.push(`${e.item.key} has not considered it; update that evaluation in the same package (RSK-8)`);
    }
    return problems;
  }
  async #lineProblems(db: Db, line: FmeaLine, revisionId: string): Promise<string[]> {
    const links = await this.#trace.links(db, { dependentRevisionIds: [revisionId] });
    const planLinks = links.filter((l) => l.type === EVALUATED_UNDER), controls = links.filter((l) => l.type === REDUCED_BY);
    const productItemId = (await this.#newest(db, this.fmeas, line.fmeaItemId))?.productItemId;
    const plan = await this.#planOf(db, planLinks);
    const problems = lineProblems(line, plan, controls.length);
    if (line.classification === 'safety' && productItemId) problems.push(...(await this.#unevaluated(db, productItemId, revisionId)));
    if (planLinks.length > 1) problems.push('it is linked to more than one Risk Plan (RSK-1)');
    if (line.classification === 'safety') for (const l of planLinks) problems.push(...(await this.#planInForce(db, l, revisionId)));
    if (plan && plan.productItemId !== productItemId) problems.push('its Risk Plan belongs to another product (RSK-1)');
    if (line.hazardItemId) {
      const hazard = await this.#newest(db, this.hazards, line.hazardItemId);
      if (hazard && hazard.productItemId !== productItemId) problems.push('its hazard belongs to another product');
    }
    for (const c of controls) {
      if (!(await this.#items.inForceWith(db, c.upstreamItemId, revisionId))) problems.push(`its control ${c.upstreamKey} is neither released nor in this package`);
      if ((await this.#newest(db, this.controls, c.upstreamItemId))?.productItemId !== productItemId) problems.push(`its control ${c.upstreamKey} belongs to another product`);
    }
    return problems;
  }

  /**
   * RSK-1: the plan must already be released. A changed plan may be released together with lines re-rated under it,
   * but a first plan may not, so criteria exist before the first results.
   */
  async #planInForce(db: Db, link: LinkView, revisionId: string): Promise<string[]> {
    const assessed = link.lastAssessment && (await this.#items.revision(db, link.lastAssessment.revisionId));
    if (assessed?.status === 'released') return [];
    if ((await sourcesOf(db, [revisionId])).size > 0) return [`an imported line is reassessed under a Risk Plan that was approved before; release ${link.upstreamKey} first (RSK-9)`];
    const line = await this.#items.item(db, (await this.#items.revision(db, revisionId)).itemId), plan = await this.#items.item(db, link.upstreamItemId);
    const changedTogether = link.upstreamReleased !== null && assessed?.id === link.upstreamOpen?.revisionId && plan.heldByPackageId !== null && plan.heldByPackageId === line.heldByPackageId;
    return changedTogether ? [] : [`it was not evaluated under a released revision of ${plan.key} (RSK-1)`];
  }

  /** Released lines that stay as they are must still be valid under changed criteria. */
  async #linesNotCoveredBy(db: Db, plan: RiskPlan, planRevisionId: string): Promise<string[]> {
    const planItem = await this.#items.item(db, (await this.#items.revision(db, planRevisionId)).itemId);
    const problems: string[] = [];
    for (const link of await this.#trace.links(db, { upstreamItemIds: [planItem.id] })) {
      if (link.dependentStatus !== 'released' || link.type !== EVALUATED_UNDER) continue;
      const open = await this.#items.open(db, link.dependentItemId), item = await this.#items.item(db, link.dependentItemId);
      if (open && item.heldByPackageId !== null && item.heldByPackageId === planItem.heldByPackageId) continue; // Its new revision is checked instead.
      const line = await this.lines.load(db, link.dependentRevisionId);
      if (line.classification !== 'safety') continue;
      const { initial, residual } = evaluations(line, plan);
      if (!initial || !residual || (residual.result === 'not_acceptable' && !line.benefitRisk.trim())) problems.push(`${link.dependentKey} must be rated again under these criteria and released in the same package`);
    }
    return problems;
  }

  async #lineFacts(db: Db, line: FmeaLine, revisionId: string): Promise<Fact[]> { return [...(await this.#historyFacts(db, line, revisionId)), ...(await this.#ratingFacts(db, line, revisionId))]; }

  /** What approvers read about an imported line. Kept apart from the current assessment, which never uses it (RSK-9). */
  async #historyFacts(db: Db, line: FmeaLine, revisionId: string): Promise<Fact[]> {
    const source = (await sourcesOf(db, [revisionId])).get(revisionId);
    if (!source) return [];
    const facts: Fact[] = [], old = source.oldRatings, [plan] = (await this.#trace.links(db, { dependentRevisionIds: [revisionId] })).filter((l) => l.type === EVALUATED_UNDER);
    if (old) {
      const mapping = await this.#approvedMapping(db, source.scopeItemId), text = [mapping ? `Explained by ${mapping.name}. Not used in the assessment below.` : 'No approved mapping. Not used in the assessment below.'];
      for (const rating of mappedRatings) if (old[rating]) { const entry = mapping && resolve(mapping.content.entries, { rating, old: old[rating] }); text.push(capital(`${named({ rating, old: old[rating] })}: ${entry ? `corresponds to ${described(entry, mapping.plan)}` : 'unresolved'}`)); }
      facts.push({ label: 'Old ratings, history only', value: text.join('\n') });
    }
    const rated = line.classification === 'quality_only' || (plan?.lastAssessment && Object.values(evaluations(line, await this.plans.load(db, plan.lastAssessment.revisionId))).every(Boolean));
    const under = plan?.lastAssessment && line.classification === 'safety' ? ` under ${plan.upstreamKey}, revision ${revisionLabel((await this.#items.revision(db, plan.lastAssessment.revisionId)).number)}` : '';
    facts.push({ label: 'Reassessment after import', value: rated ? `${line.classification === 'safety' ? `Rated again${under}` : 'Classified as quality only'}. By approving, Engineering and Quality confirm that they reassessed this line.` : 'Not rated again yet' });
    return facts;
  }
  async #ratingFacts(db: Db, line: FmeaLine, revisionId: string): Promise<Fact[]> {
    if (line.classification !== 'safety') return [];
    const links = (await this.#trace.links(db, { dependentRevisionIds: [revisionId] })).filter((l) => l.type === EVALUATED_UNDER);
    const plan = await this.#planOf(db, links);
    if (!plan) return [{ label: 'Risk evaluation', value: 'Not possible until a Risk Plan is linked' }];
    const { initial, residual } = evaluations(line, plan);
    // Texts come from the exact plan revision the line was evaluated under.
    const show = (e: Evaluation | null, r: Rating) => (e ? [
      e.result === 'acceptable' ? 'Acceptable' : 'Not acceptable',
      `Severity ${r.severity}: ${plan.severityLevels[r.severity! - 1]}`,
      `Hazardous situation ${r.situation}: ${plan.situationLevels[r.situation! - 1]}`,
      `Leads to harm ${r.harm}: ${plan.harmLevels[r.harm! - 1]}`,
      `Probability of harm ${e.probability}: ${plan.probabilityLevels[e.probability - 1]}`,
    ].join('\n') : 'Not rated completely');
    return [{ label: 'Initial risk', value: show(initial, initialRating(line)) }, { label: 'Residual risk', value: show(residual, residualRating(line)) }];
  }

  /** The Risk Plan revision in force for the product of an FMEA. */
  async #planInForceFor(db: Db, fmeaItemId: string): Promise<{ key: string; revision: ContentRevision } | null> {
    const productItemId = (await this.#newest(db, this.fmeas, fmeaItemId))?.productItemId;
    const plan = (await this.plans.list(db)).find((p) => p.released && (p.released.content as RiskPlan).productItemId === productItemId);
    return plan ? { key: plan.item.key, revision: plan.released! } : null;
  }
  async #forPlanInForce(db: Db, m: MappingInput): Promise<RatingMapping> {
    const plan = await this.#planInForceFor(db, m.fmeaItemId);
    ensure(plan, 'this product has no released Risk Plan; release it first', 'RSK-9');
    ensure(m.riskPlanRevisionId === null || m.riskPlanRevisionId === plan.revision.id, `${plan.key} changed after you opened this mapping; read its scales again`, 'RSK-9');
    return { ...m, riskPlanRevisionId: plan.revision.id };
  }
  /** A mapping counts only once released, and only while the exact Risk Plan revision it was approved for is in force. */
  async #approvedMapping(db: Db, fmeaItemId: string): Promise<{ name: string; content: RatingMapping; plan: RiskPlan } | null> {
    for (const { revisionId } of await db.select({ revisionId: ratingMappings.revisionId }).from(ratingMappings).where(eq(ratingMappings.fmeaItemId, fmeaItemId))) {
      const revision = await this.#items.revision(db, revisionId);
      if (revision.status !== 'released') continue;
      const content = await this.mappings.load(db, revisionId), planRevision = await this.#items.revision(db, content.riskPlanRevisionId);
      if (planRevision.status === 'released') return { name: `${(await this.#items.item(db, revision.itemId)).key}, revision ${revisionLabel(revision.number)}`, content, plan: await this.plans.load(db, planRevision.id) };
    }
    return null;
  }
  async #mappingProblems(db: Db, m: RatingMapping, revisionId: string): Promise<string[]> {
    const { itemId } = await this.#items.revision(db, revisionId), plan = await this.#planInForceFor(db, m.fmeaItemId);
    const problems = mappingProblems(m, await this.plans.load(db, m.riskPlanRevisionId), await this.oldRatings(db, m.fmeaItemId));
    if (plan?.revision.id !== m.riskPlanRevisionId) problems.push('it was made for a Risk Plan revision that is not in force; map the ratings again (RSK-9)');
    for (const other of await this.mappings.list(db)) if (other.item.id !== itemId && ((other.open ?? other.released)!.content as RatingMapping).fmeaItemId === m.fmeaItemId) problems.push(`${other.item.key} already maps the ratings of this FMEA`);
    return problems;
  }
  async #mappingFacts(db: Db, m: RatingMapping): Promise<Fact[]> {
    const plan = await this.plans.load(db, m.riskPlanRevisionId), revision = await this.#items.revision(db, m.riskPlanRevisionId), open = (await this.oldRatings(db, m.fmeaItemId)).filter((r) => !resolve(m.entries, r));
    return [
      { label: 'Made for', value: `${(await this.#items.item(db, revision.itemId)).key}, revision ${revisionLabel(revision.number)}${revision.status === 'released' ? '' : ', which is no longer in force. This mapping cannot be used.'}` },
      { label: 'Mapped', value: m.entries.map((e) => capital(`${named(e)}: ${described(e, plan)}`)).join('\n') || 'None' },
      { label: 'Unresolved', value: open.map((r) => capital(`${named(r)}, ${r.lines} ${r.lines === 1 ? 'line' : 'lines'}`)).join('\n') || 'None' },
    ];
  }

  async #planOf(db: Db, links: LinkView[]): Promise<RiskPlan | null> {
    const assessed = links[0]?.lastAssessment;
    return assessed ? this.plans.load(db, assessed.revisionId) : null;
  }
  async #newest<C extends Content>(db: Db, kind: ControlledContent<C>, itemId: string): Promise<C | null> {
    const revision = (await this.#items.open(db, itemId)) ?? (await this.#items.released(db, itemId));
    return revision ? kind.load(db, revision.id) : null;
  }
  async #linesNaming(db: Db, hazardRevisionId: string): Promise<string[]> {
    const { itemId } = await this.#items.revision(db, hazardRevisionId), keys = new Set<string>();
    for (const r of await this.#items.referrers(db, itemId)) if (['draft', 'in_review', 'released'].includes(r.status)) keys.add((await this.#items.item(db, r.itemId)).key);
    return [...keys].sort();
  }
}
