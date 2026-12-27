import { Body, ConflictException, Controller, Get, HttpCode, Inject, Param, ParseIntPipe, Post, Put, StreamableFile, UnprocessableEntityException } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { ProposalRefused } from '@qms/ai-work';
import { agentTaskTypes, designInputFields, gapFields, impactFields, readProposal, taskFile, type AgentTaskType } from './ai/proposal-format.ts';
import { CurrentSession, type Session } from './http.ts';
import { attachment, edit, id, main, optional, RecordRoutes } from './records.ts';
import { Services } from './services.ts';

const taskType = z.enum(agentTaskTypes), hash = z.string().max(100), sentence = z.string().trim().max(2000);
const instructions = z.strictObject({ taskType, text: z.string().trim().max(20_000) }), instructionsEdit = edit(instructions);
const task = z.strictObject({
  type: taskType, productItemId: id.nullable().default(null), changeRequestId: id.nullable().default(null), goal: main, notes: z.string().trim().max(50_000), readRevisionIds: z.array(id).max(500), reviseRevisionIds: z.array(id).max(50),
  continuesTaskId: id.nullable(), answers: z.array(z.strictObject({ question: sentence, answer: optional })).max(50),
});
const issue = z.strictObject({ snapshotHash: hash, noPersonalData: z.boolean() }), answer = z.strictObject({ text: z.string().min(1).max(500_000) }), reason = z.strictObject({ reason: main });
const acceptance = z.strictObject({ content: z.union([designInputFields, impactFields, gapFields]), basis: hash, checkedUnsourced: z.boolean(), reassessment: sentence, reason: sentence.default('') }), solution = z.strictObject({ note: main });
const help = z.strictObject({ tool: z.string().trim().min(1).max(300), use: main });

/**
 * Work for external agents, used by people. An agent itself has no access here; it uses `/mcp`. A proposal in a file
 * arrives through `proposal`, and only a signed-in person can take something over (AIW-1, AIW-2).
 */
@ApiBearerAuth()
@Controller()
export class AiWorkController extends RecordRoutes {
  constructor(@Inject(Services) s: Services) { super(s); }

  @Get('task-instructions') instructions() { return this.listOf(this.s.agentTasks.instructions); }
  @Post('task-instructions') createInstructions(@CurrentSession() u: Session, @Body({ schema: instructions }) b: z.infer<typeof instructions>) { return this.s.uow.run(u.actor, (tx) => this.s.agentTasks.createInstructions(tx, b)); }
  @Put('task-instructions/drafts/:id') @HttpCode(204) editInstructions(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: instructionsEdit }) b: z.infer<typeof instructionsEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.agentTasks.editInstructions(tx, r, b.content, b.basedOn, b.reason)); }

  @Get('agent-tasks') tasks() { return this.s.uow.read((db) => this.s.agentTasks.list(db)); }
  @Get('agent-tasks/:id') task(@Param('id', { schema: id }) t: string) { return this.s.uow.read(async (db) => ({ ...(await this.s.agentTasks.view(db, t)), directConnection: Boolean(this.s.agentAddress), agentKey: await this.s.agentKeys.of(db, t) })); }
  /** The only time the key is shown. */
  @Post('agent-tasks/:id/key')
  async makeKey(@CurrentSession() u: Session, @Param('id', { schema: id }) t: string) {
    const address = this.s.agentAddress?.href;
    if (!address) throw new ConflictException('the direct connection is not set up here; use the task file');
    return { ...(await this.s.uow.run(u.actor, (tx) => this.s.agentKeys.make(tx, t))), address };
  }
  @Post('agent-tasks/:id/key/end') @HttpCode(204) endKey(@CurrentSession() u: Session, @Param('id', { schema: id }) t: string) { return this.s.uow.run(u.actor, (tx) => this.s.agentKeys.end(tx, t)); }
  @Post('agent-tasks') async create(@CurrentSession() u: Session, @Body({ schema: task }) b: z.infer<typeof task>) { return { id: await this.s.uow.run(u.actor, (tx) => this.s.agentTasks.create(tx, b)) }; }
  @Post('agent-tasks/:id/issue') @HttpCode(204) issue(@CurrentSession() u: Session, @Param('id', { schema: id }) t: string, @Body({ schema: issue }) b: z.infer<typeof issue>) { return this.s.uow.run(u.actor, (tx) => this.s.agentTasks.issue(tx, t, b)); }
  @Post('agent-tasks/:id/cancellation') @HttpCode(204) cancel(@CurrentSession() u: Session, @Param('id', { schema: id }) t: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.agentTasks.cancel(tx, t, b.reason)); }
  /** Recorded as a handover, so it is no plain read. */
  @Post('agent-tasks/:id/file') @HttpCode(200)
  async file(@CurrentSession() u: Session, @Param('id', { schema: id }) t: string) {
    const { key, snapshot, snapshotHash } = await this.s.uow.run(u.actor, (tx) => this.s.agentTasks.handOver(tx, t, 'file'));
    return new StreamableFile(Buffer.from(taskFile(snapshot, snapshotHash)), attachment(`${key}.json`));
  }
  @Post('agent-tasks/:id/proposal')
  async propose(@CurrentSession() u: Session, @Param('id', { schema: id }) t: string, @Body({ schema: answer }) b: z.infer<typeof answer>) {
    try { const { type } = await this.s.uow.read(async (db) => { await this.s.items.ensureContributor({ db, actor: u.actor }); return this.s.agentTasks.view(db, t); }), proposal = readProposal(b.text, type as AgentTaskType); return { status: await this.s.uow.run(u.actor, (tx) => this.s.agentTasks.submit(tx, t, proposal, 'file')) }; } catch (e) {
      if (e instanceof ProposalRefused) throw new UnprocessableEntityException({ message: e.message, problems: e.problems });
      throw e;
    }
  }
  @Post('agent-tasks/:id/suggestions/:number/acceptance') @HttpCode(200) accept(@CurrentSession() u: Session, @Param('id', { schema: id }) t: string, @Param('number', ParseIntPipe) n: number, @Body({ schema: acceptance }) b: z.infer<typeof acceptance>) { return this.s.uow.run(u.actor, (tx) => this.s.agentTasks.accept(tx, t, n, b)); }
  @Post('agent-tasks/:id/suggestions/:number/rejection') @HttpCode(204) reject(@CurrentSession() u: Session, @Param('id', { schema: id }) t: string, @Param('number', ParseIntPipe) n: number, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.agentTasks.reject(tx, t, n, b.reason)); }

  @Get('traceability-gaps') gaps() { return this.s.uow.read((db) => this.s.agentTasks.gaps(db)); }
  @Post('agent-tasks/:id/suggestions/:number/solution') @HttpCode(204) solve(@CurrentSession() u: Session, @Param('id', { schema: id }) t: string, @Param('number', ParseIntPipe) n: number, @Body({ schema: solution }) b: z.infer<typeof solution>) { return this.s.uow.run(u.actor, (tx) => this.s.agentTasks.solve(tx, t, n, b.note)); }

  @Get('items/:id/ai-help') itemHelp(@Param('id', { schema: id }) item: string) { return this.s.uow.read(async (db) => this.s.aiHelp.with(db, (await this.s.items.history(db, item)).revisions.map((r) => r.id))); }
  @Get('packages/:id/ai-help') packageHelp(@Param('id', { schema: id }) p: string) { return this.s.uow.read(async (db) => this.s.aiHelp.with(db, (await this.s.packages.contents(db, p)).filter((e) => e.action === 'release').map((e) => e.revisionId))); }
  @Post('drafts/:id/ai-help') @HttpCode(204) declareHelp(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: help }) b: z.infer<typeof help>) { return this.s.uow.run(u.actor, (tx) => this.s.aiHelp.declare(tx, r, b)); }
  @Post('ai-help/:id/removal') @HttpCode(204) removeHelp(@CurrentSession() u: Session, @Param('id', { schema: id }) h: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.aiHelp.remove(tx, h, b.reason)); }

  @Get('personal-data') marked() { return this.s.uow.read((db) => this.s.personalData.all(db)); }
  @Get('items/:id/personal-data') async markOf(@Param('id', { schema: id }) item: string) { return { mark: await this.s.uow.read((db) => this.s.personalData.of(db, item)) }; }
  @Post('items/:id/personal-data') @HttpCode(204) mark(@CurrentSession() u: Session, @Param('id', { schema: id }) item: string) { return this.s.uow.run(u.actor, (tx) => this.s.personalData.mark(tx, item)); }
  @Post('items/:id/personal-data/removal') @HttpCode(204) unmark(@CurrentSession() u: Session, @Param('id', { schema: id }) item: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.personalData.unmark(tx, item, b.reason)); }
}
