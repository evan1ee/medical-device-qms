import { Body, ConflictException, Controller, Get, HttpCode, Inject, Param, ParseIntPipe, Post } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentSession, type Session } from './http.ts';
import { id, main } from './records.ts';
import { Services } from './services.ts';

const long = z.string().trim().max(10_000), noPersonalData = z.boolean();
const request = z.strictObject({ objective: long.min(1), productItemId: id, firstAssessment: long, noPersonalData }), answer = z.strictObject({ answer: main, noPersonalData }), reason = z.strictObject({ reason: main });
const acceptance = z.strictObject({ content: z.record(z.string().max(100), z.string().max(20_000).nullable()), basis: z.string().max(100), checkedUnsourced: z.boolean(), reassessment: z.string().trim().max(2000) });
const review = z.strictObject({ decision: z.enum(['returned', 'approved', 'rejected', 'completed']), note: z.string().trim().max(5000), noPersonalData: noPersonalData.default(false) });

/** Assignments for agents, used by people: requesting, answering, and deciding on what was prepared (ADR-028). The agent uses `/mcp`. */
@ApiBearerAuth()
@Controller()
export class AssignmentsController {
  constructor(@Inject(Services) private readonly s: Services) {}
  @Get('assignments') list() { return this.s.uow.read((db) => this.s.assignments.list(db)); }
  @Get('assignments/:id') one(@Param('id', { schema: id }) a: string) { return this.s.uow.read(async (db) => ({ ...(await this.s.assignments.view(db, a)), directConnection: Boolean(this.s.agentAddress) })); }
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
  @Post('assignments/:id/prepared/:number/acceptance') @HttpCode(200) accept(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string, @Param('number', ParseIntPipe) n: number, @Body({ schema: acceptance }) b: z.infer<typeof acceptance>) { return this.s.uow.run(u.actor, (tx) => this.s.assignments.accept(tx, a, n, b)); }
  @Post('assignments/:id/prepared/:number/rejection') @HttpCode(204) reject(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string, @Param('number', ParseIntPipe) n: number, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.assignments.reject(tx, a, n, b.reason)); }
  @Post('assignments/:id/reviews') @HttpCode(204) review(@CurrentSession() u: Session, @Param('id', { schema: id }) a: string, @Body({ schema: review }) b: z.infer<typeof review>) { return this.s.uow.run(u.actor, (tx) => this.s.assignments.review(tx, a, b.decision, b.note, b.noPersonalData)); }
}
