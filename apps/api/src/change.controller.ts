import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Put, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { answers, draftKinds, factAnswers, firstViews, oldPartEffects, paths, reports, starts } from '@qms/change';
import { CurrentSession, type Session } from './http.ts';
import { attachment, edit, id, main, optional, RecordRoutes } from './records.ts';
import { Services } from './services.ts';

const questions = z.strictObject({ settings: optional, administrative: optional, major: z.array(z.string().trim().max(1000)).max(50) }), questionsEdit = edit(questions);
const answer = z.enum(answers), title = z.string().trim().min(1).max(300);
const request = z.strictObject({ title, description: main, reason: main, origin: optional, replayOf: optional.default(''), questionsRevisionId: id, answers: z.strictObject({ settings: answer, administrative: answer, major: z.array(answer).max(50) }),
  answersReason: optional.default(''), plannedOn: z.iso.date().nullable().default(null), responsibleId: id.nullable().default(null), affected: z.array(z.strictObject({ itemId: id, revisionId: id, changes: z.boolean(), note: z.string().trim().max(5000) })).max(200).default([]) });
const requestEdit = z.strictObject({ content: request, basedOn: z.string().max(100) });
const reason = { basedOn: z.string().max(100), reason: z.string().trim().max(2000) };
const safetyCase = z.string().trim().max(100).optional();
const decision = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('accepted'), path: z.enum(paths), safetyCase, ...reason }), z.strictObject({ decision: z.literal('rejected'), ...reason }), z.strictObject({ decision: z.literal('merged'), intoId: id, safetyCase, ...reason })]);
const returning = z.strictObject({ reason: main }), newPackage = z.strictObject({ title }), newDraft = z.strictObject({ changeRequestId: id });
const plan = z.strictObject({ goal: optional, risk: optional, tests: optional, impacts: z.array(z.strictObject({ itemId: id, revisionId: id, changes: z.boolean(), note: z.string().trim().max(2000) })).max(1000), actions: z.array(z.strictObject({ id: id.nullable(), text: z.string().trim().max(1000), ownerId: z.union([id, z.literal('')]), dueOn: z.union([z.iso.date(), z.literal('')]) })).max(100).default([]) }), planEdit = edit(plan);
const based = z.string().max(100).nullable(), hash = z.string().max(100), note = z.string().trim().max(2000);
const review = z.strictObject({ content: z.strictObject({ results: optional, controls: optional, residualRisk: optional, notes: z.array(z.strictObject({ recordId: id, note })).max(1000), stateHash: hash }), basedOn: based });
const oldPart = z.strictObject({ effect: z.enum(oldPartEffects), note });
const effectivity = z.strictObject({ content: z.strictObject({ start: z.strictObject({ from: z.enum(starts), value: z.string().trim().max(500) }), stock: oldPart, inWork: oldPart, inField: oldPart }), basedOn: based });
const market = z.string().max(50), marketDecisions = z.strictObject({ markets: z.array(z.strictObject({ market, report: z.enum(reports), reason: note, answer: note, dueOn: z.union([z.iso.date(), z.literal('')]) })).max(20), seenHash: hash, basedOn: based });
const action = z.strictObject({ text: z.string().trim().min(1).max(1000), ownerId: id, dueOn: z.iso.date() }), outcome = z.strictObject({ outcome: main }), closure = z.strictObject({ note: z.string().trim().max(2000), basedOn: hash });
const ruleAnswers = z.strictObject({ answers: z.array(z.strictObject({ procedureRevisionId: id, question: id, answer: z.enum(factAnswers), reason: optional })).min(1).max(100) });
const activity = z.string().min(1).max(100), activityDecision = z.strictObject({ activity, applies: z.boolean(), reason: main, seen: hash }), confirmation = z.strictObject({ hash }), activityOutcome = z.strictObject({ activity, text: main, evidence: z.array(z.string().trim().max(50)).max(50) }), draftPdf = z.strictObject({ kind: z.enum(draftKinds) });
const firstView = z.strictObject({ views: z.array(z.strictObject({ market, view: z.enum(firstViews), reason: note })).max(20), basedOn: hash });

@ApiBearerAuth()
@Controller()
export class ChangeController extends RecordRoutes {
  constructor(@Inject(Services) s: Services) { super(s); }

  @Get('classification-questions') questions() { return this.listOf(this.s.changes.questions); }
  @Get('classification-questions/in-force') async inForce() { return { current: await this.s.uow.read((db) => this.s.changes.questionsInForce(db)) }; }
  @Post('classification-questions') createQuestions(@CurrentSession() u: Session, @Body({ schema: questions }) b: z.infer<typeof questions>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.createQuestions(tx, b)); }
  @Put('classification-questions/drafts/:id') @HttpCode(204) editQuestions(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: questionsEdit }) b: z.infer<typeof questionsEdit>) { return this.editDraft(u, this.s.changes.questions, r, b); }

  @Get('change-register') register() { return this.s.uow.read((db) => this.s.changes.register(db)); }
  @Get('change-requests') requests() { return this.s.uow.read((db) => this.s.changes.list(db)); }
  @Get('change-requests/:id') request(@Param('id', { schema: id }) r: string) { return this.s.uow.read((db) => this.s.changes.view(db, r)); }
  @Post('change-requests') async submit(@CurrentSession() u: Session, @Body({ schema: request }) b: z.infer<typeof request>) { return { id: await this.s.uow.run(u.actor, (tx) => this.s.changes.submit(tx, b)) }; }
  @Put('change-requests/:id') @HttpCode(204) edit(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: requestEdit }) b: z.infer<typeof requestEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.edit(tx, r, b.content, b.basedOn)); }
  /** A request that an agent prepared. The person who submits it takes it over as their own (AIW-1). */
  @Put('change-requests/:id/prepared') @HttpCode(204) editPrepared(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: requestEdit }) b: z.infer<typeof requestEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.editPrepared(tx, r, b.content, b.basedOn)); }
  @Post('change-requests/:id/submission') @HttpCode(204) submitPrepared(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: requestEdit }) b: z.infer<typeof requestEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.submitPrepared(tx, r, b.content, b.basedOn)); }
  @Post('change-requests/:id/withdrawal') @HttpCode(204) withdraw(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: returning }) b: z.infer<typeof returning>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.withdraw(tx, r, b.reason)); }
  /** Other changes in work that concern the same records. */
  @Get('change-requests/:id/similar') similar(@Param('id', { schema: id }) r: string) { return this.s.uow.read(async (db) => this.s.changes.similar(db, (await this.s.changes.view(db, r)).affected.filter((a) => a.changes).map((a) => a.itemId), r)); }

  /** Which activities the change needs, worked out from released procedures (ADR-028). */
  @Get('change-requests/:id/assessment') assessment(@Param('id', { schema: id }) r: string) { return this.s.uow.read((db) => this.s.changes.assessments.view(db, r)); }
  @Post('change-requests/:id/assessment/answers') @HttpCode(204) answerRules(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: ruleAnswers }) b: z.infer<typeof ruleAnswers>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.assessments.answer(tx, r, b.answers)); }
  @Post('change-requests/:id/assessment/decisions') @HttpCode(204) decideActivity(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: activityDecision }) b: z.infer<typeof activityDecision>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.assessments.decide(tx, r, b)); }
  @Post('change-requests/:id/assessment/confirmation') @HttpCode(204) confirmAssessment(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: confirmation }) b: z.infer<typeof confirmation>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.assessments.confirm(tx, r, b.hash)); }
  @Post('change-requests/:id/assessment/outcomes') @HttpCode(204) recordOutcome(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: activityOutcome }) { activity: a, ...b }: z.infer<typeof activityOutcome>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.assessments.recordOutcome(tx, r, a, b)); }

  /** Draft PDFs, made from the records and never signed. */
  @Get('change-requests/:id/draft-pdfs') draftPdfs(@Param('id', { schema: id }) r: string) { return this.s.uow.read((db) => this.s.changes.draftDocuments.of(db, r)); }
  @Post('change-requests/:id/draft-pdfs') makeDraftPdf(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: draftPdf }) b: z.infer<typeof draftPdf>) { return this.s.changePdfs.make(r, b.kind, u.actor, (work) => this.s.uow.run(u.actor, work)); }
  @Get('pdfs/changes/:id') async draftPdf(@Param('id', { schema: id }) p: string) { const { name, bytes } = await this.s.changePdfs.open(p); return new StreamableFile(bytes, { type: 'application/pdf', disposition: `inline; filename="${name}"` }); }

  @Post('change-requests/:id/decisions') @HttpCode(204) decide(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: decision }) b: z.infer<typeof decision>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.decide(tx, r, b)); }
  @Post('change-requests/:id/return') @HttpCode(204) returnToTriage(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: returning }) b: z.infer<typeof returning>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.returnToTriage(tx, r, b.reason)); }
  @Post('change-requests/:id/packages') async openPackage(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: newPackage }) b: z.infer<typeof newPackage>) { return { id: await this.s.uow.run(u.actor, (tx) => this.s.changes.openPackage(tx, r, b.title)) }; }

  @Post('change-requests/:id/actions') @HttpCode(204) addAction(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: action }) b: z.infer<typeof action>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.closing.add(tx, r, b)); }
  @Post('change-requests/:id/actions/:actionId/outcome') @HttpCode(204) finishAction(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Param('actionId', { schema: id }) a: string, @Body({ schema: outcome }) b: z.infer<typeof outcome>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.closing.finish(tx, r, a, b.outcome)); }
  @Post('change-requests/:id/closure') @HttpCode(204) close(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: closure }) b: z.infer<typeof closure>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.closing.close(tx, r, b)); }

  /** The audit package of a released change (ADR-025). */
  @Get('change-requests/:id/audit-packages') auditPackages(@Param('id', { schema: id }) r: string) { return this.s.uow.read((db) => this.s.changes.auditPackages.list(db, r)); }
  @Post('change-requests/:id/audit-packages') makeAuditPackage(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string) { return this.s.auditPackages.make(u.actor, r); }
  @Get('audit-packages/:id/content') @Header('X-Content-Type-Options', 'nosniff') @Header('Cache-Control', 'no-store')
  async auditPackage(@Param('id', { schema: id }) p: string) { const { name, bytes } = await this.s.auditPackages.download(p); return new StreamableFile(bytes, attachment(name)); }

  @Get('change-requests/:id/plan') async plan(@Param('id', { schema: id }) r: string) { return { plan: await this.s.uow.read((db) => this.s.changes.plans.view(db, r)) }; }
  @Post('change-requests/:id/plan') @HttpCode(204) startPlan(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string) { return this.s.uow.run(u.actor, (tx) => this.s.changes.startPlan(tx, r)); }
  @Post('change-requests/:id/gate-1') async openGate1(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string) { return { id: await this.s.uow.run(u.actor, (tx) => this.s.changes.openGate1(tx, r)) }; }
  @Get('change-requests/:id/release') release(@Param('id', { schema: id }) r: string) { return this.s.uow.read((db) => this.s.changes.releases.view(db, r)); }
  @Put('change-requests/:id/review') @HttpCode(204) saveReview(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: review }) b: z.infer<typeof review>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.releases.saveReview(tx, r, b.content, b.basedOn)); }
  @Put('change-requests/:id/effectivity') @HttpCode(204) saveEffectivity(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: effectivity }) b: z.infer<typeof effectivity>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.releases.saveEffectivity(tx, r, b.content, b.basedOn)); }
  @Post('change-requests/:id/regulatory-decision') @HttpCode(204) decideOnMarkets(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: marketDecisions }) { basedOn, ...b }: z.infer<typeof marketDecisions>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.releases.decideOnMarkets(tx, r, b, basedOn)); }
  @Post('change-requests/:id/gate-2') async openGate2(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string) { return { id: await this.s.uow.run(u.actor, (tx) => this.s.changes.openGate2(tx, r)) }; }
  @Post('change-requests/:id/release-package') async openRelease(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string) { return { id: await this.s.uow.run(u.actor, (tx) => this.s.changes.openRelease(tx, r)) }; }
  /** A draft of a released record always belongs to a change (CHG-11). */
  @Post('items/:id/drafts') async openDraft(@CurrentSession() u: Session, @Param('id', { schema: id }) item: string, @Body({ schema: newDraft }) b: z.infer<typeof newDraft>) { return { revisionId: await this.s.uow.run(u.actor, (tx) => this.s.changes.openDraft(tx, b.changeRequestId, item)) }; }
  @Get('items/:id/change') itemChange(@Param('id', { schema: id }) item: string) { return this.s.uow.read(async (db) => ({ holder: await this.s.changes.holderOf(db, item), effectivity: await this.s.changes.releases.effectivityOf(db, item) })); }

  @Put('change-plans/drafts/:id') @HttpCode(204) editPlan(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: planEdit }) b: z.infer<typeof planEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.plans.edit(tx, r, b.content, b.basedOn)); }
  @Post('change-plans/drafts/:id/first-view') @HttpCode(204) giveFirstView(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: firstView }) b: z.infer<typeof firstView>) { return this.s.uow.run(u.actor, (tx) => this.s.changes.plans.giveFirstView(tx, r, b.views, b.basedOn)); }
}
