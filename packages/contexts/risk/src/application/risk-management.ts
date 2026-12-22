import { checkFiles, ControlledContent, ensure, type Content, type ContentRevision, type Db, type EvidenceService, type Fact, type Item, type ItemService, type LinkView, type Reference, type TraceService, type Tx } from '@qms/kernel';
import { fitTables, planProblems, type Evaluation, type Rating } from '../domain/plan.ts';
import { controlProblems, EVALUATED_UNDER, evaluations, fmeaProblems, hazardProblems, initialRating, lineProblems, REDUCED_BY, residualRating } from '../domain/records.ts';
import { CONCLUDES_ON, conclusionProblems, CONSIDERS, evaluationProblems, notConsidered, openControls, SHOWN_BY, uncovered, type RiskOverview } from '../domain/conclusions.ts';
import type { ControlConclusion, Fmea, FmeaLine, Hazard, RiskControl, RiskEvaluation, RiskPlan } from '../domain/types.ts';
import { controlConclusions, fmeaLines, fmeas, hazards, riskControls, riskEvaluations, riskPlans } from '../infrastructure/schema.ts';

const product: Reference = { field: 'productItemId', type: 'product.product', label: 'product' };

export class RiskManagement {
  readonly plans: ControlledContent<RiskPlan>;
  readonly hazards: ControlledContent<Hazard>;
  readonly fmeas: ControlledContent<Fmea>;
  readonly lines: ControlledContent<FmeaLine>;
  readonly controls: ControlledContent<RiskControl>;
  readonly conclusions: ControlledContent<ControlConclusion>;
  readonly evaluations: ControlledContent<RiskEvaluation>;
  readonly #items: ItemService;
  readonly #trace: TraceService;
  readonly #evidence: EvidenceService;

  constructor(items: ItemService, trace: TraceService, evidence: EvidenceService) {
    this.#items = items; this.#trace = trace; this.#evidence = evidence;
    this.plans = new ControlledContent(items, {
      type: 'risk.plan', prefix: 'RP', approvalClass: 'risk_plan', table: riskPlans, references: [product], normalize: fitTables,
      problems: async (plan, db, revisionId) => [...planProblems(plan), ...(await this.#linesNotCoveredBy(db, plan, revisionId))],
    });
    this.hazards = new ControlledContent(items, {
      type: 'risk.hazard', prefix: 'HZ', approvalClass: 'risk', table: hazards, references: [product],
      problems: async (h, db, revisionId) => [...hazardProblems(h, await this.#linesNaming(db, revisionId)), ...(await this.#unevaluated(db, h.productItemId, revisionId))],
      facts: async (_, db, revisionId) => [{ label: 'FMEA lines', value: (await this.#linesNaming(db, revisionId)).join(', ') || 'None yet' }],
    });
    this.fmeas = new ControlledContent(items, { type: 'risk.fmea', prefix: 'FM', approvalClass: 'risk', table: fmeas, references: [product], problems: fmeaProblems });
    this.controls = new ControlledContent(items, { type: 'risk.control', prefix: 'RC', approvalClass: 'risk', table: riskControls, references: [product], problems: controlProblems });
    this.lines = new ControlledContent(items, {
      type: 'risk.fmea_line', prefix: 'FL', approvalClass: 'risk', table: fmeaLines,
      references: [{ field: 'fmeaItemId', type: 'risk.fmea', label: 'FMEA' }, { field: 'hazardItemId', type: 'risk.hazard', label: 'hazard' }],
      problems: (line, db, revisionId) => this.#lineProblems(db, line, revisionId),
      facts: (line, db, revisionId) => this.#lineFacts(db, line, revisionId),
    });
    this.conclusions = new ControlledContent(items, {
      type: 'risk.control_conclusion', prefix: 'CC', approvalClass: 'risk', table: controlConclusions,
      problems: (c, db, revisionId) => this.#conclusionProblems(db, c, revisionId),
      facts: async (c, db, revisionId) => [{ label: 'Concludes on', value: (await this.#conclusionLinks(db, revisionId)).control?.upstreamKey ?? 'No control linked yet' }],
    });
    this.evaluations = new ControlledContent(items, {
      type: 'risk.evaluation', prefix: 'RE', approvalClass: 'risk', table: riskEvaluations, references: [product],
      problems: async (e, db, revisionId) => evaluationProblems(e, await this.#overview(db, e.productItemId, revisionId)),
      facts: async (e, db, revisionId) => this.#evaluationFacts(await this.#overview(db, e.productItemId, revisionId)),
    });
  }

  /** A product has one Risk Plan, so every line is judged by the same criteria. */
  async createPlan(tx: Tx, plan: RiskPlan) {
    const existing = (await this.plans.list(tx.db)).find((p) => ((p.open ?? p.released)!.content as RiskPlan).productItemId === plan.productItemId);
    ensure(!existing, `this product already has a Risk Plan, ${existing?.item.key}`);
    return this.plans.create(tx, plan);
  }

  /** A product has one overall evaluation, revised as its risks change. */
  async createEvaluation(tx: Tx, evaluation: RiskEvaluation) {
    const existing = (await this.evaluations.list(tx.db)).find((e) => ((e.open ?? e.released)!.content as RiskEvaluation).productItemId === evaluation.productItemId);
    ensure(!existing, `this product already has an overall evaluation, ${existing?.item.key}`);
    return this.evaluations.create(tx, evaluation);
  }
  async createConclusion(tx: Tx, c: ControlConclusion) { await checkFiles(tx.db, c.fileIds); return this.conclusions.create(tx, c); }
  async editConclusion(tx: Tx, revisionId: string, c: ControlConclusion, basedOn: string, reason?: string) { await checkFiles(tx.db, c.fileIds); await this.conclusions.edit(tx, revisionId, c, basedOn, reason); }

  /** A person states that they considered every current risk. Each one becomes a link, so a later change makes the evaluation suspect. */
  async consider(tx: Tx, revisionId: string, rationale: string): Promise<number> {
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
    const pick = (rows: { item: Item; open: ContentRevision | null; released: ContentRevision | null }[]): Row[] => rows.map(({ item, open, released }) => {
      const together = open !== null && item.heldByPackageId !== null && item.heldByPackageId === own.heldByPackageId;
      return { item, revision: together || !released ? open! : released, inForce: together || released !== null };
    });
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

  async #lineFacts(db: Db, line: FmeaLine, revisionId: string): Promise<Fact[]> {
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
