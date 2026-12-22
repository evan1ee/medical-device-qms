import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { aspects, classifications, controlTypes, fmeaTypes, mappedRatings, planScales, triggerTypes } from '@qms/risk';
import { CurrentSession, type Session } from './http.ts';
import { edit, id, main, optional, RecordRoutes } from './records.ts';
import { Services } from './services.ts';

const levels = z.array(z.string().trim().min(1).max(500)).max(10), rating = z.number().int().min(1).max(10).nullable();
const plan = z.strictObject({
  productItemId: id, scope: main, reviewNeeds: optional, severityLevels: levels, situationLevels: levels, harmLevels: levels, probabilityLevels: levels,
  combination: z.array(z.number().int().min(0).max(10)).max(100), acceptability: z.array(z.enum(['', 'acceptable', 'not_acceptable'])).max(100),
});
const hazard = z.strictObject({ productItemId: id, name: main, description: optional, applicability: z.enum(['applies', 'not_applicable']), rationale: optional });
const fmea = z.strictObject({ productItemId: id, name: main, type: z.enum(fmeaTypes), scope: optional });
const control = z.strictObject({ productItemId: id, description: main, type: z.enum(controlTypes), newHazards: z.enum(['', 'none', 'found']), newHazardsAssessment: optional });
const line = z.strictObject({
  fmeaItemId: id, hazardItemId: id.nullable(), functionOrStep: main, triggerType: z.enum(triggerTypes), trigger: optional, cause: optional, hazardousSituation: optional, harm: optional,
  classification: z.enum(classifications), classificationRationale: optional,
  initialSeverity: rating, initialSituation: rating, initialHarm: rating, residualSeverity: rating, residualSituation: rating, residualHarm: rating, furtherReduction: optional, benefitRisk: optional,
});
const conclusion = z.strictObject({ aspect: z.enum(aspects), result: z.enum(['', 'yes', 'no']), rationale: optional, fileIds: z.array(id).max(50) });
const evaluation = z.strictObject({ productItemId: id, result: z.enum(['', 'acceptable', 'not_acceptable']), rationale: optional });
// The old text is compared exactly, so it is not trimmed.
const mapping = z.strictObject({ fmeaItemId: id, riskPlanRevisionId: id.nullable(), rationale: main, entries: z.array(z.strictObject({ rating: z.enum(mappedRatings), old: z.string().min(1).max(5000), scale: z.enum(planScales), level: z.number().int().min(1).max(10) })).max(500) });
const mappingEdit = edit(mapping);
const consideration = z.strictObject({ rationale: main });
const conclusionEdit = edit(conclusion), evaluationEdit = edit(evaluation);
const planEdit = edit(plan), hazardEdit = edit(hazard), fmeaEdit = edit(fmea), controlEdit = edit(control), lineEdit = edit(line);

/** Risk Plan, hazards, FMEAs, FMEA lines, risk controls and the conclusions about them. */
@ApiBearerAuth()
@Controller()
export class RiskController extends RecordRoutes {
  constructor(@Inject(Services) s: Services) { super(s); }

  @Get('risk-plans') plans() { return this.listOf(this.s.risk.plans); }
  @Post('risk-plans') createPlan(@CurrentSession() u: Session, @Body({ schema: plan }) b: z.infer<typeof plan>) { return this.s.uow.run(u.actor, (tx) => this.s.risk.createPlan(tx, b)); }
  @Put('risk-plans/drafts/:id') @HttpCode(204) editPlan(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: planEdit }) b: z.infer<typeof planEdit>) { return this.editDraft(u, this.s.risk.plans, r, b); }

  @Get('hazards') hazards() { return this.listOf(this.s.risk.hazards); }
  @Post('hazards') createHazard(@CurrentSession() u: Session, @Body({ schema: hazard }) b: z.infer<typeof hazard>) { return this.createOne(u, this.s.risk.hazards, b); }
  @Put('hazards/drafts/:id') @HttpCode(204) editHazard(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: hazardEdit }) b: z.infer<typeof hazardEdit>) { return this.editDraft(u, this.s.risk.hazards, r, b); }

  @Get('fmeas') fmeas() { return this.listOf(this.s.risk.fmeas); }
  @Post('fmeas') createFmea(@CurrentSession() u: Session, @Body({ schema: fmea }) b: z.infer<typeof fmea>) { return this.createOne(u, this.s.risk.fmeas, b); }
  @Put('fmeas/drafts/:id') @HttpCode(204) editFmea(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: fmeaEdit }) b: z.infer<typeof fmeaEdit>) { return this.editDraft(u, this.s.risk.fmeas, r, b); }

  /** The different old ratings imported into an FMEA. History only. */
  @Get('fmeas/:id/old-ratings') oldRatings(@Param('id', { schema: id }) fmea: string) { return this.s.uow.read((db) => this.s.risk.oldRatings(db, fmea)); }

  @Get('rating-mappings') mappings() { return this.listOf(this.s.risk.mappings); }
  @Post('rating-mappings') createMapping(@CurrentSession() u: Session, @Body({ schema: mapping }) b: z.infer<typeof mapping>) { return this.s.uow.run(u.actor, (tx) => this.s.risk.createMapping(tx, b)); }
  @Put('rating-mappings/drafts/:id') @HttpCode(204) editMapping(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: mappingEdit }) b: z.infer<typeof mappingEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.risk.editMapping(tx, r, b.content, b.basedOn, b.reason)); }

  @Get('fmea-lines') lines() { return this.listOf(this.s.risk.lines); }
  @Post('fmea-lines') createLine(@CurrentSession() u: Session, @Body({ schema: line }) b: z.infer<typeof line>) { return this.createOne(u, this.s.risk.lines, b); }
  @Put('fmea-lines/drafts/:id') @HttpCode(204) editLine(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: lineEdit }) b: z.infer<typeof lineEdit>) { return this.editDraft(u, this.s.risk.lines, r, b); }

  @Get('risk-controls') controls() { return this.listOf(this.s.risk.controls); }
  @Post('risk-controls') createControl(@CurrentSession() u: Session, @Body({ schema: control }) b: z.infer<typeof control>) { return this.createOne(u, this.s.risk.controls, b); }
  @Put('risk-controls/drafts/:id') @HttpCode(204) editControl(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: controlEdit }) b: z.infer<typeof controlEdit>) { return this.editDraft(u, this.s.risk.controls, r, b); }

  @Get('control-conclusions') conclusions() { return this.listOf(this.s.risk.conclusions); }
  @Post('control-conclusions') createConclusion(@CurrentSession() u: Session, @Body({ schema: conclusion }) b: z.infer<typeof conclusion>) { return this.s.uow.run(u.actor, (tx) => this.s.risk.createConclusion(tx, b)); }
  @Put('control-conclusions/drafts/:id') @HttpCode(204) editConclusion(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: conclusionEdit }) b: z.infer<typeof conclusionEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.risk.editConclusion(tx, r, b.content, b.basedOn, b.reason)); }

  @Get('risk-evaluations') evaluations() { return this.listOf(this.s.risk.evaluations); }
  @Post('risk-evaluations') createEvaluation(@CurrentSession() u: Session, @Body({ schema: evaluation }) b: z.infer<typeof evaluation>) { return this.s.uow.run(u.actor, (tx) => this.s.risk.createEvaluation(tx, b)); }
  @Put('risk-evaluations/drafts/:id') @HttpCode(204) editEvaluation(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: evaluationEdit }) b: z.infer<typeof evaluationEdit>) { return this.editDraft(u, this.s.risk.evaluations, r, b); }
  /** A person states that they considered every current risk record. */
  @Post('risk-evaluations/drafts/:id/consideration') async consider(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: consideration }) b: z.infer<typeof consideration>) { return { considered: await this.s.uow.run(u.actor, (tx) => this.s.risk.consider(tx, r, b.rationale)) }; }
}
