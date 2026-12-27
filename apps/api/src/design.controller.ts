import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { markets } from '@qms/product';
import { CurrentSession, type Session } from './http.ts';
import { decimal, edit, id, main, optional, RecordRoutes } from './records.ts';
import { Services } from './services.ts';

const code = z.string().trim().max(50), chosenMarkets = z.array(z.strictObject({ market: code, deviceClass: code, route: code })).max(20);
const product = z.strictObject({ name: main, description: optional, markets: chosenMarkets }), newProduct = product.extend({ markets: chosenMarkets.default([]) });
const part = z.strictObject({ productItemId: id, partNumber: main, name: optional });
const need = z.strictObject({ productItemId: id, statement: main, source: optional });
/** Also what an agent may suggest, apart from the product. */
export const input = z.strictObject({ productItemId: id, statement: main, otherSource: optional, acceptanceCriterion: optional, lowerLimit: decimal, upperLimit: decimal, unit: optional });
const output = z.strictObject({ productItemId: id, partItemId: id.nullable(), title: main, documentNumber: optional, documentRevision: optional, documentLocation: optional, drawing: z.strictObject({ fileId: id.nullable(), cadFileIds: z.array(id).max(200), madeFromCad: z.boolean() }).nullable() });
const bom = z.strictObject({ productItemId: id, assemblyItemId: id.nullable(), name: main, lines: z.array(z.strictObject({ partItemId: id, quantity: z.string().regex(/^\d{1,9}(\.\d{1,6})?$/, 'write a quantity such as 2 or 0.5'), unit: z.string().trim().max(50), note: z.string().trim().max(500) })).max(2000) });
const transfer = z.strictObject({ productItemId: id, partItemId: id.nullable(), title: main, manufacturingDocuments: optional, workInstructions: optional, inspection: optional, readiness: optional });
const bomEdit = edit(bom), transferEdit = edit(transfer);
const productEdit = edit(product), partEdit = edit(part), needEdit = edit(need), inputEdit = edit(input), outputEdit = edit(output);

@ApiBearerAuth()
@Controller()
export class DesignController extends RecordRoutes {
  constructor(@Inject(Services) s: Services) { super(s); }

  /** The markets that a product can be meant for, with their classes and routes. */
  @Get('markets') markets() { return markets; }
  @Get('products') products() { return this.listOf(this.s.product.products); }
  @Post('products') createProduct(@CurrentSession() u: Session, @Body({ schema: newProduct }) b: z.infer<typeof newProduct>) { return this.createOne(u, this.s.product.products, b); }
  @Put('products/drafts/:id') @HttpCode(204) editProduct(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: productEdit }) b: z.infer<typeof productEdit>) { return this.editDraft(u, this.s.product.products, r, b); }

  @Get('parts') parts() { return this.listOf(this.s.product.parts); }
  @Post('parts') createPart(@CurrentSession() u: Session, @Body({ schema: part }) b: z.infer<typeof part>) { return this.createOne(u, this.s.product.parts, b); }
  @Put('parts/drafts/:id') @HttpCode(204) editPart(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: partEdit }) b: z.infer<typeof partEdit>) { return this.editDraft(u, this.s.product.parts, r, b); }

  @Get('boms') boms() { return this.listOf(this.s.product.boms); }
  @Post('boms') createBom(@CurrentSession() u: Session, @Body({ schema: bom }) b: z.infer<typeof bom>) { return this.createOne(u, this.s.product.boms, b); }
  @Put('boms/drafts/:id') @HttpCode(204) editBom(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: bomEdit }) b: z.infer<typeof bomEdit>) { return this.editDraft(u, this.s.product.boms, r, b); }

  @Get('user-needs') needs() { return this.listOf(this.s.design.userNeeds); }
  @Post('user-needs') createNeed(@CurrentSession() u: Session, @Body({ schema: need }) b: z.infer<typeof need>) { return this.createOne(u, this.s.design.userNeeds, b); }
  @Put('user-needs/drafts/:id') @HttpCode(204) editNeed(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: needEdit }) b: z.infer<typeof needEdit>) { return this.editDraft(u, this.s.design.userNeeds, r, b); }

  @Get('design-inputs') inputs() { return this.listOf(this.s.design.inputs); }
  @Post('design-inputs') createInput(@CurrentSession() u: Session, @Body({ schema: input }) b: z.infer<typeof input>) { return this.createOne(u, this.s.design.inputs, b); }
  @Put('design-inputs/drafts/:id') @HttpCode(204) editInput(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: inputEdit }) b: z.infer<typeof inputEdit>) { return this.editDraft(u, this.s.design.inputs, r, b); }

  @Get('design-transfers') transfers() { return this.listOf(this.s.design.transfers); }
  @Post('design-transfers') createTransfer(@CurrentSession() u: Session, @Body({ schema: transfer }) b: z.infer<typeof transfer>) { return this.createOne(u, this.s.design.transfers, b); }
  @Put('design-transfers/drafts/:id') @HttpCode(204) editTransfer(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: transferEdit }) b: z.infer<typeof transferEdit>) { return this.editDraft(u, this.s.design.transfers, r, b); }

  @Get('design-outputs') outputs() { return this.listOf(this.s.design.outputs); }
  @Post('design-outputs') createOutput(@CurrentSession() u: Session, @Body({ schema: output }) b: z.infer<typeof output>) { return this.createOne(u, this.s.design.outputs, b); }
  @Put('design-outputs/drafts/:id') @HttpCode(204) editOutput(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: outputEdit }) b: z.infer<typeof outputEdit>) { return this.editDraft(u, this.s.design.outputs, r, b); }
}
