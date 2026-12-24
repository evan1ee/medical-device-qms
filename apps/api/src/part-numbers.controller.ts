import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { numberTypes, type NumberType } from '@qms/product';
import { CurrentSession, type Session } from './http.ts';
import { Services } from './services.ts';

const id = z.uuid();
const type = z.enum(Object.keys(numberTypes) as [NumberType, ...NumberType[]]);
const description = z.string().trim().min(1).max(500);
const described = z.strictObject({ type, description });
const existing = z.strictObject({ rows: z.array(z.strictObject({ number: z.string().trim().max(100), type, description })).min(1).max(5000) });
const reason = z.strictObject({ reason: z.string().trim().min(1).max(2000) });

@ApiBearerAuth()
@Controller('part-numbers')
export class PartNumbersController {
  constructor(@Inject(Services) private readonly s: Services) {}

  @Get()
  list() { return this.s.uow.read((db) => this.s.product.numbers.list(db)); }
  @Post()
  assign(@CurrentSession() { actor }: Session, @Body({ schema: described }) b: z.infer<typeof described>) { return this.s.uow.run(actor, (tx) => this.s.product.numbers.assign(tx, b)); }
  @Post('existing') @HttpCode(204)
  add(@CurrentSession() { actor }: Session, @Body({ schema: existing }) b: z.infer<typeof existing>) { return this.s.uow.run(actor, (tx) => this.s.product.numbers.addExisting(tx, b.rows)); }
  @Put(':id') @HttpCode(204)
  correct(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) numberId: string, @Body({ schema: described }) b: z.infer<typeof described>) { return this.s.uow.run(actor, (tx) => this.s.product.numbers.correct(tx, numberId, b)); }
  @Post(':id/withdrawal') @HttpCode(204)
  withdraw(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) numberId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(actor, (tx) => this.s.product.numbers.withdraw(tx, numberId, b.reason)); }
  @Post(':id/reinstatement') @HttpCode(204)
  reinstate(@CurrentSession() { actor }: Session, @Param('id', { schema: id }) numberId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(actor, (tx) => this.s.product.numbers.reinstate(tx, numberId, b.reason)); }
}
