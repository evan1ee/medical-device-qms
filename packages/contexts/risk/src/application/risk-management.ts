import { ControlledContent, ensure, type Content, type Db, type Fact, type ItemService, type LinkView, type Reference, type TraceService, type Tx } from '@qms/kernel';
import { fitTables, planProblems, type Evaluation, type Rating } from '../domain/plan.ts';
import { controlProblems, EVALUATED_UNDER, evaluations, fmeaProblems, hazardProblems, initialRating, lineProblems, REDUCED_BY, residualRating } from '../domain/records.ts';
import type { Fmea, FmeaLine, Hazard, RiskControl, RiskPlan } from '../domain/types.ts';
import { fmeaLines, fmeas, hazards, riskControls, riskPlans } from '../infrastructure/schema.ts';

const product: Reference = { field: 'productItemId', type: 'product.product', label: 'product' };

export class RiskManagement {
  readonly plans: ControlledContent<RiskPlan>;
  readonly hazards: ControlledContent<Hazard>;
  readonly fmeas: ControlledContent<Fmea>;
  readonly lines: ControlledContent<FmeaLine>;
  readonly controls: ControlledContent<RiskControl>;
  readonly #items: ItemService;
  readonly #trace: TraceService;

  constructor(items: ItemService, trace: TraceService) {
    this.#items = items; this.#trace = trace;
    this.plans = new ControlledContent(items, {
      type: 'risk.plan', prefix: 'RP', approvalClass: 'risk_plan', table: riskPlans, references: [product], normalize: fitTables,
      problems: async (plan, db, revisionId) => [...planProblems(plan), ...(await this.#linesNotCoveredBy(db, plan, revisionId))],
    });
    this.hazards = new ControlledContent(items, {
      type: 'risk.hazard', prefix: 'HZ', approvalClass: 'risk', table: hazards, references: [product],
      problems: async (h, db, revisionId) => hazardProblems(h, await this.#linesNaming(db, revisionId)),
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
  }

  /** A product has one Risk Plan, so every line is judged by the same criteria. */
  async createPlan(tx: Tx, plan: RiskPlan) {
    const existing = (await this.plans.list(tx.db)).find((p) => ((p.open ?? p.released)!.content as RiskPlan).productItemId === plan.productItemId);
    ensure(!existing, `this product already has a Risk Plan, ${existing?.item.key}`);
    return this.plans.create(tx, plan);
  }

  async #lineProblems(db: Db, line: FmeaLine, revisionId: string): Promise<string[]> {
    const links = await this.#trace.links(db, { dependentRevisionIds: [revisionId] });
    const planLinks = links.filter((l) => l.type === EVALUATED_UNDER), controls = links.filter((l) => l.type === REDUCED_BY);
    const productItemId = (await this.#newest(db, this.fmeas, line.fmeaItemId))?.productItemId;
    const plan = await this.#planOf(db, planLinks);
    const problems = lineProblems(line, plan, controls.length);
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
