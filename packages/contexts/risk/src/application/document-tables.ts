import { afterRelease, filesById, type ControlledContent, type Content, type Db, type DocumentTable, type EvidenceService, type Item, type ItemService, type ShownRevision, type TraceService } from '@qms/kernel';
import { CONCLUDES_ON, SHOWN_BY } from '../domain/conclusions.ts';
import { evaluate, type Evaluation, type Rating } from '../domain/plan.ts';
import { EVALUATED_UNDER, initialRating, REDUCED_BY, residualRating } from '../domain/records.ts';
import type { RiskPlan } from '../domain/types.ts';
import type { RiskManagement } from './risk-management.ts';

type Of = { productItemId: string; packageId: string | null };
type Row<C> = { item: Item; revisionId: string; content: C; shown: ShownRevision };
const results = { acceptable: 'Acceptable', not_acceptable: 'Not acceptable', '': 'Not decided' }, triggers = { failure: 'Failure', use_error: 'Use error', normal_use: 'Normal use' };
const controlTypes = { design: 'Safe by design', protective: 'Protective measure', information: 'Information for safety' };
const named = (s: ShownRevision) => `${s.key}\nrevision ${s.label}`, paragraph = (...parts: string[]) => parts.filter((p) => p.trim()).join('\n');

/** The tables of a risk management report. Each shows every current record of the product. */
export function riskTables({ items, trace, evidence, risk }: { items: ItemService; trace: TraceService; evidence: EvidenceService; risk: RiskManagement }): DocumentTable[] {
  async function rowsOf<C extends Content>(db: Db, kind: ControlledContent<C>, { packageId }: Of, belongs: (content: C) => boolean): Promise<Row<C>[]> {
    return (await kind.list(db)).flatMap((r) => {
      const after = afterRelease(r, packageId), content = after?.revision.content as C;
      return after && belongs(content) ? [{ item: r.item, revisionId: after.revision.id, content, shown: { itemId: r.item.id, revisionId: after.revision.id, key: r.item.key, label: after.revision.label, inForce: after.inForce } }] : [];
    });
  }
  const own = (of: Of) => (c: { productItemId: string }) => c.productItemId === of.productItemId;
  /** Reads all links at once, because a report can show hundreds of lines. */
  async function linksOf(db: Db, rows: { revisionId: string }[]) { const all = await trace.links(db, { dependentRevisionIds: rows.map((r) => r.revisionId) }); return (revisionId: string, type: string) => all.filter((l) => l.dependentRevisionId === revisionId && l.type === type); }
  const once = <T>(read: (id: string) => Promise<T>) => { const known = new Map<string, Promise<T>>(); return (id: string): Promise<T> => { const value = known.get(id) ?? read(id); known.set(id, value); return value; }; };
  const withAll = (rows: (ShownRevision | null | undefined)[]) => rows.filter((s): s is ShownRevision => !!s);
  // Every risk table needs the Risk Owner, whatever the package, as the Risk Plan does (ADR-021, decision 9).
  const base = { approvalClass: 'risk_plan', whenEmpty: null, wide: false } as const;

  return [
    {
      ...base, id: 'risk.criteria', name: 'Criteria for risk acceptability', whenEmpty: 'the product has no Risk Plan', columns: [{ title: 'Risk Plan', width: 14 }, { title: 'Level', width: 24 }, { title: 'Meaning', width: 31 }, { title: 'Rule', width: 31 }],
      async rows(db, of) {
        return (await rowsOf(db, risk.plans, of, own(of))).flatMap(({ content: p, shown }) => {
          const each = (name: string, levels: string[], rule: (i: number) => string) => levels.map((meaning, i) => [`${name} ${i + 1}`, meaning, rule(i)]);
          const acceptable = (severity: number) => { const at = p.probabilityLevels.flatMap((_, i) => (p.acceptability[severity * p.probabilityLevels.length + i] === 'acceptable' ? [i + 1] : [])); return at.length ? `Acceptable at probability of harm ${at.join(', ')}` : 'Never acceptable'; };
          const from = (probability: number) => p.combination.flatMap((v, i) => (v === probability + 1 ? [`${Math.floor(i / p.harmLevels.length) + 1} and ${(i % p.harmLevels.length) + 1}`] : [])).join('; ');
          return [['Scope', p.scope, ''], ...(p.reviewNeeds.trim() ? [['Reviews', p.reviewNeeds, '']] : []), ...each('Severity', p.severityLevels, acceptable), ...each('Probability of the hazardous situation', p.situationLevels, () => ''), ...each('Probability that it leads to harm', p.harmLevels, () => ''),
            ...each('Probability of harm', p.probabilityLevels, (i) => (from(i) ? `Results from hazardous situation and harm: ${from(i)}` : 'Results from no combination'))].map((cells) => ({ cells: [named(shown), ...cells], shows: [shown] }));
        });
      },
    },
    {
      ...base, id: 'risk.hazards', name: 'Hazards', whenEmpty: 'the product has no hazards', columns: [{ title: 'Number', width: 14 }, { title: 'Hazard', width: 24 }, { title: 'Description', width: 31 }, { title: 'Applies to the product', width: 31 }],
      async rows(db, of) { return (await rowsOf(db, risk.hazards, of, own(of))).map(({ content: h, shown }) => ({ cells: [named(shown), h.name, h.description, h.applicability === 'applies' ? 'Yes' : `No. ${h.rationale}`], shows: [shown] })); },
    },
    {
      ...base, id: 'risk.lines', name: 'Risks that affect safety', wide: true,
      columns: [{ title: 'Number', width: 8 }, { title: 'Function or step', width: 10 }, { title: 'Cause', width: 13 }, { title: 'Hazardous situation and harm', width: 16 }, { title: 'Initial risk', width: 11 }, { title: 'Controls', width: 17 }, { title: 'Residual risk', width: 11 }, { title: 'Why it is not reduced further', width: 14 }],
      async rows(db, of) {
        const fmeas = new Set((await rowsOf(db, risk.fmeas, of, own(of))).map((f) => f.item.id)), rows = [];
        const lines = await rowsOf(db, risk.lines, of, (c) => fmeas.has(c.fmeaItemId) && c.classification === 'safety'), links = await linksOf(db, lines);
        const shownItem = once((id) => items.shownWith(db, id, of.packageId)), planOf = once((id) => risk.plans.load(db, id)), hazardOf = once((id) => risk.hazards.load(db, id)), controlOf = once((id) => risk.controls.load(db, id));
        for (const { content: l, revisionId, shown } of lines) {
          const [planLink] = links(revisionId, EVALUATED_UNDER), plan = planLink?.lastAssessment ? await planOf(planLink.lastAssessment.revisionId) : null;
          const hazard = l.hazardItemId ? await shownItem(l.hazardItemId) : null, hazardName = hazard ? (await hazardOf(hazard.revisionId)).name : '', controls: ShownRevision[] = [], texts: string[] = [];
          for (const link of links(revisionId, REDUCED_BY)) { const c = await shownItem(link.upstreamItemId); if (c) { controls.push(c); texts.push(`${c.key}: ${(await controlOf(c.revisionId)).description}`); } }
          rows.push({
            cells: [named(shown), l.functionOrStep, paragraph(`${triggers[l.triggerType]}${l.trigger.trim() ? `: ${l.trigger}` : ''}`, l.cause), paragraph(hazard ? `${hazard.key}: ${hazardName}` : 'No hazard named', l.hazardousSituation, `Harm: ${l.harm}`),
              described(plan, initialRating(l)), texts.join('\n') || 'None', described(plan, residualRating(l)), paragraph(l.furtherReduction, l.benefitRisk.trim() && `Benefit and risk: ${l.benefitRisk}`)],
            shows: withAll([shown, hazard, ...controls]),
          });
        }
        return rows;
      },
    },
    {
      ...base, id: 'risk.controls', name: 'Risk controls', columns: [{ title: 'Number', width: 14 }, { title: 'Control', width: 34 }, { title: 'Type', width: 18 }, { title: 'New hazards from the control', width: 34 }],
      async rows(db, of) { return (await rowsOf(db, risk.controls, of, own(of))).map(({ content: c, shown }) => ({ cells: [named(shown), c.description, controlTypes[c.type], paragraph({ none: 'None', found: 'Found', '': 'Not assessed' }[c.newHazards], c.newHazardsAssessment)], shows: [shown] })); },
    },
    {
      ...base, id: 'risk.conclusions', name: 'Implementation and effectiveness of the risk controls', columns: [{ title: 'Number', width: 14 }, { title: 'Control', width: 14 }, { title: 'Conclusion', width: 20 }, { title: 'Reasoning', width: 30 }, { title: 'Evidence', width: 22 }],
      async rows(db, of) {
        const controls = new Map((await rowsOf(db, risk.controls, of, own(of))).map((c) => [c.item.id, c.shown])), rows = [];
        const conclusions = await rowsOf(db, risk.conclusions, of, () => true), links = await linksOf(db, conclusions);
        for (const { content: c, revisionId, shown } of conclusions) {
          const [link] = links(revisionId, CONCLUDES_ON), control = link && controls.get(link.upstreamItemId);
          if (!control) continue; // It concludes on a control of another product.
          const outputs = []; for (const l of links(revisionId, SHOWN_BY)) outputs.push(await items.shownWith(db, l.upstreamItemId, of.packageId));
          const tests = await evidence.links(db, { dependentRevisionIds: [revisionId] }), files = await filesById(db, c.fileIds), shows = withAll([shown, control, ...outputs]);
          rows.push({
            cells: [named(shown), named(control), `${c.aspect === 'implemented' ? 'Implemented' : 'Effective'}: ${{ yes: 'yes', no: 'no', '': 'not decided' }[c.result]}`, c.rationale, [...withAll(outputs).map((o) => `${o.key}, revision ${o.label}`), ...tests.map((t) => t.recordKey), ...files.map((f) => f.key)].join('\n') || 'None'],
            shows, problems: tests.filter((t) => t.state === 'suspect').map((t) => `${shown.key} relies on ${t.recordKey}, but ${t.reasons.join(' and ')}; check it first (REL-5)`),
          });
        }
        return rows.sort((a, b) => a.cells[1]!.localeCompare(b.cells[1]!, 'en', { numeric: true }));
      },
    },
    {
      ...base, id: 'risk.evaluation', name: 'Overall residual risk', whenEmpty: 'the product has no overall evaluation of its residual risk', columns: [{ title: 'Number', width: 14 }, { title: 'Conclusion', width: 22 }, { title: 'Reasoning', width: 64 }],
      async rows(db, of) { return (await rowsOf(db, risk.evaluations, of, own(of))).map(({ content: e, shown }) => ({ cells: [named(shown), results[e.result], e.rationale], shows: [shown] })); },
    },
  ];
}

/** Texts come from the exact plan revision the line was evaluated under. */
function described(plan: RiskPlan | null, r: Rating): string {
  const e: Evaluation | null = plan && evaluate(plan, r);
  return e ? `${results[e.result]}\nSeverity ${r.severity}\nProbability of harm ${e.probability} (situation ${r.situation}, harm ${r.harm})` : 'Not rated';
}
