import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentSession, type Session } from './http.ts';
import { decimal, edit, id, main, optional, RecordRoutes } from './records.ts';
import { Services } from './services.ts';

const product = z.strictObject({ name: main, description: optional });
const part = z.strictObject({ productItemId: id, partNumber: main, name: optional });
const need = z.strictObject({ productItemId: id, statement: main, source: optional });
/** Also what an agent may suggest, apart from the product. */
export const input = z.strictObject({ productItemId: id, statement: main, otherSource: optional, acceptanceCriterion: optional, lowerLimit: decimal, upperLimit: decimal, unit: optional });
const output = z.strictObject({ productItemId: id, partItemId: id.nullable(), title: main, documentNumber: optional, documentRevision: optional, documentLocation: optional, drawing: z.strictObject({ fileId: id.nullable(), cadFileIds: z.array(id).max(200), madeFromCad: z.boolean() }).nullable() });
const productEdit = edit(product), partEdit = edit(part), needEdit = edit(need), inputEdit = edit(input), outputEdit = edit(output);

/** Products, parts, user needs, design inputs and design outputs. */
@ApiBearerAuth()
@Controller()
export class DesignController extends RecordRoutes {
  constructor(@Inject(Services) s: Services) { super(s); }

  @Get('products') products() { return this.listOf(this.s.product.products); }
  @Post('products') createProduct(@CurrentSession() u: Session, @Body({ schema: product }) b: z.infer<typeof product>) { return this.createOne(u, this.s.product.products, b); }
  @Put('products/drafts/:id') @HttpCode(204) editProduct(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: productEdit }) b: z.infer<typeof productEdit>) { return this.editDraft(u, this.s.product.products, r, b); }

  @Get('parts') parts() { return this.listOf(this.s.product.parts); }
  @Post('parts') createPart(@CurrentSession() u: Session, @Body({ schema: part }) b: z.infer<typeof part>) { return this.createOne(u, this.s.product.parts, b); }
  @Put('parts/drafts/:id') @HttpCode(204) editPart(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: partEdit }) b: z.infer<typeof partEdit>) { return this.editDraft(u, this.s.product.parts, r, b); }

  @Get('user-needs') needs() { return this.listOf(this.s.design.userNeeds); }
  @Post('user-needs') createNeed(@CurrentSession() u: Session, @Body({ schema: need }) b: z.infer<typeof need>) { return this.createOne(u, this.s.design.userNeeds, b); }
  @Put('user-needs/drafts/:id') @HttpCode(204) editNeed(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: needEdit }) b: z.infer<typeof needEdit>) { return this.editDraft(u, this.s.design.userNeeds, r, b); }

  @Get('design-inputs') inputs() { return this.listOf(this.s.design.inputs); }
  @Post('design-inputs') createInput(@CurrentSession() u: Session, @Body({ schema: input }) b: z.infer<typeof input>) { return this.createOne(u, this.s.design.inputs, b); }
  @Put('design-inputs/drafts/:id') @HttpCode(204) editInput(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: inputEdit }) b: z.infer<typeof inputEdit>) { return this.editDraft(u, this.s.design.inputs, r, b); }

  @Get('design-outputs') outputs() { return this.listOf(this.s.design.outputs); }
  @Post('design-outputs') createOutput(@CurrentSession() u: Session, @Body({ schema: output }) b: z.infer<typeof output>) { return this.createOne(u, this.s.design.outputs, b); }
  @Put('design-outputs/drafts/:id') @HttpCode(204) editOutput(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: outputEdit }) b: z.infer<typeof outputEdit>) { return this.editDraft(u, this.s.design.outputs, r, b); }
}
