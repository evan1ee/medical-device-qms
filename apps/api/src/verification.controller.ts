import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { REVIEW } from '@qms/design';
import { DEVIATION, dispositions, purposes, results, TEST } from '@qms/verification';
import { CurrentSession, type Session } from './http.ts';
import { decimal, edit, id, main, optional, RecordRoutes } from './records.ts';
import { Services } from './services.ts';

const day = z.iso.date().nullable(), files = z.array(id).max(50), short = z.string().trim().min(1).max(300);
const protocol = z.strictObject({ productItemId: id, title: main, purpose: z.enum(purposes), method: optional, sampleSize: z.number().int().min(1).max(500).nullable(), sampleRationale: optional });
const start = z.strictObject({ protocolItemId: id, outputRevisionId: id });
const testEntries = z.strictObject({
  testedOn: day, samples: optional, notes: optional, fileIds: files,
  equipment: z.array(z.strictObject({ name: short, calibrationDue: day, note: optional })).max(50),
  results: z.array(z.strictObject({ sample: short, entries: z.array(z.strictObject({ value: decimal, observation: optional, result: z.enum(results) })).max(50) })).max(500),
});
const deviationEntries = { description: main, assessment: optional, disposition: z.enum(dispositions), fileIds: files };
const deviation = z.strictObject({ testId: id, ...deviationEntries });
const review = z.strictObject({
  productItemId: id, title: main, heldOn: day, scope: optional, reviewedRevisionIds: z.array(id).max(500), guests: optional, decisions: optional, fileIds: files,
  participants: z.array(z.strictObject({ userId: id, role: optional })).max(50),
  actions: z.array(z.strictObject({ id: id.nullable(), text: main, ownerId: id, dueOn: day, blocking: z.boolean() })).max(200),
});
const protocolEdit = edit(protocol), testEdit = edit(testEntries), deviationEdit = edit(z.strictObject(deviationEntries)), reviewEdit = edit(review);
const confirmation = z.strictObject({ revisionId: id, contentHash: z.string().max(100), rationale: main });
const closure = z.strictObject({ outcome: main });

/** Protocols, tests, deviations and design reviews. */
@ApiBearerAuth()
@Controller()
export class VerificationController extends RecordRoutes {
  constructor(@Inject(Services) s: Services) { super(s); }

  @Get('protocols') protocols() { return this.listOf(this.s.verification.protocols); }
  @Post('protocols') createProtocol(@CurrentSession() u: Session, @Body({ schema: protocol }) b: z.infer<typeof protocol>) { return this.createOne(u, this.s.verification.protocols, b); }
  @Put('protocols/drafts/:id') @HttpCode(204) editProtocol(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: protocolEdit }) b: z.infer<typeof protocolEdit>) { return this.editDraft(u, this.s.verification.protocols, r, b); }

  @Get('tests') tests() { return this.s.uow.read((db) => this.s.records.list(db, TEST)); }
  @Post('tests') startTest(@CurrentSession() u: Session, @Body({ schema: start }) b: z.infer<typeof start>) { return this.s.uow.run(u.actor, (tx) => this.s.verification.startTest(tx, b)); }
  @Put('tests/versions/:id') @HttpCode(204) recordTest(@CurrentSession() u: Session, @Param('id', { schema: id }) v: string, @Body({ schema: testEdit }) b: z.infer<typeof testEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.verification.recordTest(tx, v, b.content, b.basedOn, b.reason)); }
  @Get('verification-coverage') coverage() { return this.s.uow.read((db) => this.s.verification.coverage(db)); }

  @Get('deviations') deviations() { return this.s.uow.read((db) => this.s.records.list(db, DEVIATION)); }
  @Post('deviations') openDeviation(@CurrentSession() u: Session, @Body({ schema: deviation }) b: z.infer<typeof deviation>) { return this.s.uow.run(u.actor, (tx) => this.s.verification.openDeviation(tx, b)); }
  @Put('deviations/versions/:id') @HttpCode(204) editDeviation(@CurrentSession() u: Session, @Param('id', { schema: id }) v: string, @Body({ schema: deviationEdit }) b: z.infer<typeof deviationEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.verification.editDeviation(tx, v, b.content, b.basedOn)); }

  @Get('design-reviews') reviews() { return this.s.uow.read((db) => this.s.records.list(db, REVIEW)); }
  @Post('design-reviews') createReview(@CurrentSession() u: Session, @Body({ schema: review }) b: z.infer<typeof review>) { return this.s.uow.run(u.actor, (tx) => this.s.reviews.create(tx, b)); }
  @Put('design-reviews/versions/:id') @HttpCode(204) editReview(@CurrentSession() u: Session, @Param('id', { schema: id }) v: string, @Body({ schema: reviewEdit }) b: z.infer<typeof reviewEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.reviews.edit(tx, v, b.content, b.basedOn)); }
  @Get('review-actions') actions() { return this.s.uow.read((db) => this.s.reviews.actions(db)); }
  @Get('design-reviews/:id/reviewed-records') reviewed(@Param('id', { schema: id }) r: string) { return this.s.uow.read((db) => this.s.reviews.reviewed(db, r)); }
  @Post('design-reviews/:id/confirmations') @HttpCode(204) confirmChange(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: confirmation }) b: z.infer<typeof confirmation>) { return this.s.uow.run(u.actor, (tx) => this.s.reviews.confirmChange(tx, { ...b, reviewId: r })); }
  @Post('design-reviews/:id/actions/:actionId/closure') @HttpCode(204) closeAction(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Param('actionId', { schema: id }) a: string, @Body({ schema: closure }) b: z.infer<typeof closure>) { return this.s.uow.run(u.actor, (tx) => this.s.reviews.closeAction(tx, r, a, b.outcome)); }
}
