import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { auditHistory } from '@qms/kernel';
import { chainOfItem, chainOfRecord } from './chain.ts';
import { CurrentSession, type Session } from './http.ts';
import { search } from './search.ts';
import { Services } from './services.ts';

const id = z.uuid();
const text = z.string().min(1).max(2000);
const hash = z.string().max(100);
const words = z.string().trim().min(2).max(200);
const reason = z.strictObject({ reason: text });
const newPackage = z.strictObject({ kind: z.enum(['baseline', 'settings']), title: z.string().min(1).max(300) }); // First releases. Changes start from their Change Request.
const entry = z.discriminatedUnion('action', [z.strictObject({ action: z.literal('release'), revisionId: id }), z.strictObject({ action: z.literal('withdraw'), itemId: id, reason: text })]);
const signature = z.strictObject({ manifestHash: z.string().max(100), meaning: z.enum(['authored', 'reviewed', 'approved']), approvalFunction: z.string().max(50).optional(), confirmation: z.string().max(200) });
const newLink = z.strictObject({ type: z.string().regex(/^[a-z_]{2,50}$/), dependentRevisionId: id, upstreamRevisionId: id, upstreamHash: hash, rationale: text });
const assessment = z.strictObject({ upstreamRevisionId: id, upstreamHash: hash, rationale: text });

@ApiBearerAuth()
@Controller()
export class KernelController {
  constructor(@Inject(Services) private readonly s: Services) {}

  @Get('items/:id')
  item(@Param('id', { schema: id }) itemId: string) { return this.s.uow.read((db) => this.s.items.history(db, itemId)); }
  @Get('items/:id/links')
  itemLinks(@Param('id', { schema: id }) itemId: string) { return this.s.uow.read((db) => this.s.trace.around(db, itemId)); }
  @Get('items/:id/chain')
  itemChain(@Param('id', { schema: id }) itemId: string) { return this.s.uow.read((db) => chainOfItem(this.s, db, itemId)); }
  @Get('records/:id/chain')
  recordChain(@Param('id', { schema: id }) recordId: string) { return this.s.uow.read((db) => chainOfRecord(this.s, db, recordId)); }
  @Get('search')
  search(@Query('find', { schema: words }) find: string) { return this.s.uow.read((db) => search(this.s, db, find)); }
  @Post('drafts/:id/discard') @HttpCode(204)
  discard(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) revisionId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(actor, (tx) => this.s.items.discard(tx, revisionId, b.reason)); }

  @Post('packages')
  async createPackage(@CurrentSession() { actor }: Session, @Body({ schema: newPackage }) b: z.infer<typeof newPackage>) { return { id: await this.s.uow.run(actor, (tx) => this.s.packages.create(tx, b)) }; }
  @Get('packages')
  packages() { return this.s.uow.read((db) => this.s.packages.list(db)); }
  @Get('packages/:id')
  package(@Param('id', { schema: id }) packageId: string) { return this.s.uow.read((db) => this.s.packages.view(db, packageId)); }
  @Post('packages/:id/entries') @HttpCode(204)
  addEntry(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) packageId: string, @Body({ schema: entry }) b: z.infer<typeof entry>) {
    return this.s.uow.run(actor, (tx) => (b.action === 'release' ? this.s.packages.addDraft(tx, packageId, b.revisionId) : this.s.packages.addWithdrawal(tx, packageId, b.itemId, b.reason)));
  }
  @Delete('packages/:id/entries/:itemId') @HttpCode(204)
  removeEntry(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) packageId: string, @Param('itemId', { schema: id }) itemId: string) { return this.s.uow.run(actor, (tx) => this.s.packages.remove(tx, packageId, itemId)); }
  @Post('packages/:id/submission') @HttpCode(204)
  submit(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) packageId: string) { return this.s.packages.prepareAndSubmit(this.s.uow, actor, packageId); }
  @Post('packages/:id/return') @HttpCode(204)
  returnPackage(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) packageId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(actor, (tx) => this.s.packages.returnForWork(tx, packageId, b.reason)); }
  @Post('packages/:id/cancellation') @HttpCode(204)
  cancel(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) packageId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(actor, (tx) => this.s.packages.cancel(tx, packageId, b.reason)); }
  @Post('packages/:id/signatures') @HttpCode(204)
  sign(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) packageId: string, @Body({ schema: signature }) b: z.infer<typeof signature>) { return this.s.uow.run(actor, (tx) => this.s.packages.sign(tx, { ...b, packageId })); }
  @Post('packages/:id/release') @HttpCode(204)
  release(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) packageId: string) { return this.s.uow.run(actor, (tx) => this.s.packages.release(tx, packageId)); }

  @Post('links')
  async link(@CurrentSession() { actor }: Session, @Body({ schema: newLink }) b: z.infer<typeof newLink>) { return { id: await this.s.uow.run(actor, (tx) => this.s.trace.link(tx, b)) }; }
  @Get('links')
  links() { return this.s.uow.read((db) => this.s.trace.current(db)); }
  @Get('links/suspect')
  suspect() { return this.s.uow.read((db) => this.s.trace.suspect(db)); }
  @Post('links/:id/assessments') @HttpCode(204)
  assess(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) linkId: string, @Body({ schema: assessment }) b: z.infer<typeof assessment>) { return this.s.uow.run(actor, (tx) => this.s.trace.assess(tx, { linkId, ...b })); }
  @Post('links/:id/removal') @HttpCode(204)
  unlink(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) linkId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(actor, (tx) => this.s.trace.unlink(tx, linkId, b.reason)); }

  @Get('audit/:objectType/:objectId')
  audit(@Param('objectType', { schema: z.enum(['item', 'package', 'user', 'delegation', 'record', 'evidence', 'file', 'import', 'change_request', 'agent_task', 'assignment']) }) objectType: string, @Param('objectId', { schema: id }) objectId: string) { return this.s.uow.read((db) => auditHistory(db, objectType, objectId)); }
}
