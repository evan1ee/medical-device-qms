import { Body, ConflictException, Controller, Get, HttpCode, Inject, Param, ParseIntPipe, Post } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import type { PreparedView } from '@qms/ai-work';
import { ensure, type Db } from '@qms/kernel';
import { CurrentSession, type Session } from './http.ts';
import { id, main } from './records.ts';
import { Services } from './services.ts';

const long = z.string().trim().max(10_000), noPersonalData = z.boolean();
const request = z.strictObject({ objective: long.min(1), productItemId: id, firstAssessment: long, noPersonalData }), answer = z.strictObject({ answer: main, noPersonalData }), reason = z.strictObject({ reason: main });
const acceptance = z.strictObject({ content: z.record(z.string().max(100), z.string().max(20_000).nullable()), basis: z.string().max(100), checkedUnsourced: z.boolean(), reassessment: z.string().trim().max(2000) });
const bulkAcceptance = z.strictObject({ items: z.array(z.strictObject({ number: z.number().int().min(1), basis: z.string().min(1).max(100) })).min(1).max(200) });
const baselinePackage = z.strictObject({ title: z.string().trim().min(1).max(300) });
const review = z.strictObject({ decision: z.enum(['returned', 'approved', 'rejected', 'completed']), note: z.string().trim().max(5000), noPersonalData: noPersonalData.default(false) });

/** Assignments for agents, used by people: requesting, answering, and deciding on what was prepared (ADR-028). The agent uses `/mcp`. */
@ApiBearerAuth()
@Controller()
export class AssignmentsController {
  constructor(@Inject(Services) private readonly s: Services) {}
  @Get('assignments') list() { return this.s.uow.read((db) => this.s.assignments.list(db)); }
  @Get('assignments/:id') one(@Param('id', { schema: id }) a: string) {
    return this.s.uow.read(async (db) => {
      const view = await this.s.assignments.view(db, a);
      return { ...view, directConnection: Boolean(this.s.agentAddress), packableDrafts: view.change ? [] : await this.#packableDrafts(db, view.prepared) };
    });
  }
  @Get('change-requests/:id/assignments') ofChange(@Param('id', { schema: id }) r: string) { return this.s.uow.read(async (db) => (await this.s.assignments.ofChange(db, r)).map(({ id, key, status, objective }) => ({ id, key, status, objective }))); }
  @Post('assignments') async request(@CurrentSession() u: Session, @Body({ schema: request }) b: z.infer<typeof request>) { return { id: await this.s.uow.run(u.actor, (tx) => this.s.assignments.request(tx, b)) }; }
  /** The only time the key is shown. */
  @Post('assignments/:id/key') async makeKey(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string) {
    const address = this.s.agentAddress?.href;
    if (!address) throw new ConflictException('the direct connection for agents is not set up here');
    return { ...(await this.s.uow.run(u.actor, (tx) => this.s.assignments.makeKey(tx, a))), address };
  }
  @Post('assignments/:id/key/end') @HttpCode(204) endKey(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string) { return this.s.uow.run(u.actor, (tx) => this.s.assignments.endKey(tx, a)); }
  @Post('assignments/:id/questions/:number/answer') @HttpCode(204) answer(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string, @Param('number', ParseIntPipe) n: number, @Body({ schema: answer }) b: z.infer<typeof answer>) { return this.s.uow.run(u.actor, (tx) => this.s.assignments.answer(tx, a, n, b.answer, b.noPersonalData)); }
  @Post('assignments/:id/prepared/acceptance') @HttpCode(200) async acceptSourced(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string, @Body({ schema: bulkAcceptance }) b: z.infer<typeof bulkAcceptance>) {
    return { accepted: await this.s.uow.run(u.actor, (tx) => this.s.assignments.acceptSourced(tx, a, b.items)) };
  }
  @Post('assignments/:id/prepared/:number/acceptance') @HttpCode(200) accept(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string, @Param('number', ParseIntPipe) n: number, @Body({ schema: acceptance }) b: z.infer<typeof acceptance>) { return this.s.uow.run(u.actor, (tx) => this.s.assignments.accept(tx, a, n, b)); }
  @Post('assignments/:id/prepared/:number/rejection') @HttpCode(204) reject(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string, @Param('number', ParseIntPipe) n: number, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.assignments.reject(tx, a, n, b.reason)); }
  @Post('assignments/:id/package') async createPackage(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string, @Body({ schema: baselinePackage }) b: z.infer<typeof baselinePackage>) {
    return this.s.uow.run(u.actor, async (tx) => {
      await this.s.items.ensureContributor(tx);
      const v = await this.s.assignments.view(tx.db, a);
      ensure(!v.change, 'this assignment belongs to a Change Request; create packages on the Change Request page instead');
      const drafts = await this.#packableDrafts(tx.db, v.prepared);
      ensure(drafts.length > 0, 'there are no accepted baseline drafts ready to put into a package');
      const packageId = await this.s.packages.create(tx, { kind: 'baseline', title: b.title });
      for (const d of drafts) await this.s.packages.addDraft(tx, packageId, d.revisionId);
      return { id: packageId, added: drafts.length };
    });
  }
  @Post('assignments/:id/reviews') @HttpCode(204) review(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string, @Body({ schema: review }) b: z.infer<typeof review>) { return this.s.uow.run(u.actor, (tx) => this.s.assignments.review(tx, a, b.decision, b.note, b.noPersonalData)); }

  async #packableDrafts(db: Db, prepared: PreparedView[]): Promise<{ itemId: string; revisionId: string; key: string }[]> {
    const ids = [...new Set(prepared.flatMap((p) => (p.decision?.itemId && ['accepted', 'edited'].includes(p.decision.decision) ? [p.decision.itemId] : [])))];
    const drafts: { itemId: string; revisionId: string; key: string }[] = [];
    for (const itemId of ids) {
      const item = await this.s.items.item(db, itemId);
      const open = await this.s.items.open(db, itemId);
      const released = await this.s.items.released(db, itemId);
      if (open?.status === 'draft' && !released && item.heldByPackageId === null) {
        drafts.push({ itemId, revisionId: open.id, key: item.key });
      }
    }
    return drafts;
  }
}
