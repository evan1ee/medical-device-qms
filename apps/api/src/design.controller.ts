import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import type { Content, ControlledContent } from '@qms/kernel';
import { CurrentSession, type Session } from './http.ts';
import { Services } from './services.ts';

const id = z.uuid();
// Drafts may be incomplete. What is missing is reported before release, so only the identifying field is required here.
const main = z.string().trim().min(1).max(5000), optional = z.string().trim().max(5000);
const decimal = z.string().regex(/^-?\d{1,12}(\.\d{1,9})?$/, 'write a number such as 25.5').nullable();
const product = z.strictObject({ name: main, description: optional });
const part = z.strictObject({ productItemId: id, partNumber: main, name: optional });
const need = z.strictObject({ productItemId: id, statement: main, source: optional });
const input = z.strictObject({ productItemId: id, statement: main, otherSource: optional, acceptanceCriterion: optional, lowerLimit: decimal, upperLimit: decimal, unit: optional });
const output = z.strictObject({ productItemId: id, partItemId: id.nullable(), title: main, documentNumber: optional, documentRevision: optional, documentLocation: optional });
const edit = <T extends z.ZodType>(content: T) => z.strictObject({ content, basedOn: z.string().max(100), reason: z.string().max(2000).optional() });
const productEdit = edit(product), partEdit = edit(part), needEdit = edit(need), inputEdit = edit(input), outputEdit = edit(output);

/** Products, parts, user needs, design inputs and design outputs. */
@ApiBearerAuth()
@Controller()
export class DesignController {
  constructor(@Inject(Services) private readonly s: Services) {}

  @Get('products') products() { return this.#list(this.s.product.products); }
  @Post('products') createProduct(@CurrentSession() u: Session, @Body({ schema: product }) b: z.infer<typeof product>) { return this.#create(u, this.s.product.products, b); }
  @Put('products/drafts/:id') @HttpCode(204) editProduct(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: productEdit }) b: z.infer<typeof productEdit>) { return this.#edit(u, this.s.product.products, r, b); }

  @Get('parts') parts() { return this.#list(this.s.product.parts); }
  @Post('parts') createPart(@CurrentSession() u: Session, @Body({ schema: part }) b: z.infer<typeof part>) { return this.#create(u, this.s.product.parts, b); }
  @Put('parts/drafts/:id') @HttpCode(204) editPart(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: partEdit }) b: z.infer<typeof partEdit>) { return this.#edit(u, this.s.product.parts, r, b); }

  @Get('user-needs') needs() { return this.#list(this.s.design.userNeeds); }
  @Post('user-needs') createNeed(@CurrentSession() u: Session, @Body({ schema: need }) b: z.infer<typeof need>) { return this.#create(u, this.s.design.userNeeds, b); }
  @Put('user-needs/drafts/:id') @HttpCode(204) editNeed(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: needEdit }) b: z.infer<typeof needEdit>) { return this.#edit(u, this.s.design.userNeeds, r, b); }

  @Get('design-inputs') inputs() { return this.#list(this.s.design.inputs); }
  @Post('design-inputs') createInput(@CurrentSession() u: Session, @Body({ schema: input }) b: z.infer<typeof input>) { return this.#create(u, this.s.design.inputs, b); }
  @Put('design-inputs/drafts/:id') @HttpCode(204) editInput(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: inputEdit }) b: z.infer<typeof inputEdit>) { return this.#edit(u, this.s.design.inputs, r, b); }

  @Get('design-outputs') outputs() { return this.#list(this.s.design.outputs); }
  @Post('design-outputs') createOutput(@CurrentSession() u: Session, @Body({ schema: output }) b: z.infer<typeof output>) { return this.#create(u, this.s.design.outputs, b); }
  @Put('design-outputs/drafts/:id') @HttpCode(204) editOutput(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: outputEdit }) b: z.infer<typeof outputEdit>) { return this.#edit(u, this.s.design.outputs, r, b); }

  #list<C extends Content>(kind: ControlledContent<C>) { return this.s.uow.read((db) => kind.list(db)); }
  #create<C extends Content>(u: Session, kind: ControlledContent<C>, content: C) { return this.s.uow.run(u.actor, (tx) => kind.create(tx, content)); }
  #edit<C extends Content>(u: Session, kind: ControlledContent<C>, revisionId: string, b: { content: C; basedOn: string; reason?: string | undefined }) { return this.s.uow.run(u.actor, (tx) => kind.edit(tx, revisionId, b.content, b.basedOn, b.reason)); }
}
