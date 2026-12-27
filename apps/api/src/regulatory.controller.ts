import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { topics } from '@qms/regulatory';
import { CurrentSession, type Session } from './http.ts';
import { nearby } from './markets.ts';
import { edit, id, main, optional, RecordRoutes } from './records.ts';
import { Services } from './services.ts';

const code = z.string().trim().max(50), codes = z.array(code).max(20);
const company = z.strictObject({ name: main, address: optional }), companyEdit = edit(company);
const newList = z.strictObject({ market: code });
const line = z.strictObject({ code, title: optional, citation: optional, topic: code, shows: optional, classes: codes, routes: codes });
const listEdit = edit(z.strictObject({ checkedAgainst: optional, lines: z.array(line).max(300) }));
const newFile = z.strictObject({ productItemId: id, market: code });
const answer = z.strictObject({ code, applies: z.enum(['', 'yes', 'no']), note: optional, evidence: z.array(z.strictObject({ key: z.string().trim().min(1).max(50), version: z.string().max(100).nullable() })).max(50) });
const fileEdit = edit(z.strictObject({ lines: z.array(answer).max(300) }));

/** What the markets ask for and what shows that a product meets it. People only: there is no agent operation for any of this (ADR-034). */
@ApiBearerAuth()
@Controller()
export class RegulatoryController extends RecordRoutes {
  constructor(@Inject(Services) s: Services) { super(s); }

  @Get('companies') companies() { return this.listOf(this.s.regulatory.companies); }
  @Post('companies') createCompany(@CurrentSession() u: Session, @Body({ schema: company }) b: z.infer<typeof company>) { return this.s.uow.run(u.actor, (tx) => this.s.regulatory.createCompany(tx, b)); }
  @Put('companies/drafts/:id') @HttpCode(204) editCompany(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: companyEdit }) b: z.infer<typeof companyEdit>) { return this.editDraft(u, this.s.regulatory.companies, r, b); }

  @Get('requirement-topics') topics() { return topics; }
  @Get('market-requirements') lists() { return this.listOf(this.s.regulatory.requirements); }
  @Get('market-requirements/revisions/:id') list(@Param('id', { schema: id }) r: string) { return this.s.uow.read((db) => this.s.regulatory.requirements.load(db, r)); }
  @Post('market-requirements') createList(@CurrentSession() u: Session, @Body({ schema: newList }) b: z.infer<typeof newList>) { return this.s.uow.run(u.actor, (tx) => this.s.regulatory.createRequirements(tx, b.market)); }
  @Put('market-requirements/drafts/:id') @HttpCode(204) editList(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: listEdit }) b: z.infer<typeof listEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.regulatory.editRequirements(tx, r, b.content, b.basedOn, b.reason)); }

  @Get('market-files') files() { return this.listOf(this.s.regulatory.files); }
  @Get('market-files/:id') file(@Param('id', { schema: id }) i: string) { return this.s.uow.read(async (db) => { const view = await this.s.regulatory.view(db, i); return { ...view, nearby: view.revision.status === 'draft' ? await nearby(this.s, db, view.productItemId) : {} }; }); }
  @Post('market-files') startFile(@CurrentSession() u: Session, @Body({ schema: newFile }) b: z.infer<typeof newFile>) { return this.s.uow.run(u.actor, (tx) => this.s.regulatory.startFile(tx, b.productItemId, b.market)); }
  @Put('market-files/drafts/:id') @HttpCode(204) editFile(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: fileEdit }) b: z.infer<typeof fileEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.regulatory.editFile(tx, r, b.content, b.basedOn)); }

  /** How far every product is in every market it is meant for. */
  @Get('market-readiness')
  readiness() {
    return this.s.uow.read(async (db) => {
      const result = [];
      for (const { item, open, released } of await this.s.product.products.list(db)) {
        const shown = open ?? released; if (!shown) continue;
        result.push({ itemId: item.id, key: item.key, name: (shown.content as { name: string }).name, markets: await this.s.regulatory.readiness(db, item.id) });
      }
      return result;
    });
  }
}
