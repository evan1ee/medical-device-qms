import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentSession, type Session } from './http.ts';
import { Services } from './services.ts';

const id = z.uuid();
const quantity = z.int().min(1).max(1_000_000_000);
const made = z.strictObject({ partNumberId: id, producedOn: z.iso.date(), quantity });
const corrected = z.strictObject({ quantity, reason: z.string().trim().min(1).max(2000) });
const reason = z.strictObject({ reason: z.string().trim().min(1).max(2000) });

@ApiBearerAuth()
@Controller('batches')
export class BatchesController {
  constructor(@Inject(Services) private readonly s: Services) {}

  @Get()
  list() { return this.s.uow.read((db) => this.s.product.batches.list(db)); }
  @Post()
  assign(@CurrentSession() { actor }: Session, @Body({ schema: made }) b: z.infer<typeof made>) { return this.s.uow.run(actor, (tx) => this.s.product.batches.assign(tx, b)); }
  @Put(':id') @HttpCode(204)
  correct(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) batchId: string, @Body({ schema: corrected }) b: z.infer<typeof corrected>) { return this.s.uow.run(actor, (tx) => this.s.product.batches.correct(tx, batchId, b)); }
  @Post(':id/withdrawal') @HttpCode(204)
  withdraw(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) batchId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(actor, (tx) => this.s.product.batches.withdraw(tx, batchId, b.reason)); }
  @Post(':id/reinstatement') @HttpCode(204)
  reinstate(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) batchId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(actor, (tx) => this.s.product.batches.reinstate(tx, batchId, b.reason)); }
}
