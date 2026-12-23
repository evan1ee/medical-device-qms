import { Body, Controller, Get, Header, HttpCode, Inject, NotFoundException, Param, Post, Put, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { withIdentifiers } from '@qms/documents';
import { findByNumber } from '@qms/kernel';
import { CurrentSession, type Session } from './http.ts';
import { edit, id, main, optional, RecordRoutes } from './records.ts';
import { typeName } from './audit-package/labels.ts';
import { recordKinds } from './record-kinds.ts';
import { Services } from './services.ts';

const key = z.string().regex(/^[A-Z]{1,5}-\d{1,9}$/), line = z.string().max(5000).regex(/^[^\p{Cc}]*$/u, 'text cannot contain line breaks or control characters');
const styled = z.strictObject({ text: line.min(1), bold: z.boolean(), italic: z.boolean() }), run = z.union([styled, z.strictObject({ record: key })]);
/** Fixed wording is the same in every document, so it cannot name records or show pictures. */
const prose = <R extends z.ZodType>(runs: R) => [z.strictObject({ type: z.literal('paragraph'), runs: z.array(runs).max(500) }), z.strictObject({ type: z.literal('list'), numbered: z.boolean(), items: z.array(z.array(runs).max(500)).min(1).max(300) })] as const;
const fixed = z.array(z.discriminatedUnion('type', [...prose(styled)])).max(500);
const text = z.array(z.discriminatedUnion('type', [...prose(run), z.strictObject({ type: z.literal('picture'), fileId: id, caption: line })])).max(500);

const controlledFile = z.strictObject({ productItemId: id.nullable(), title: main, source: z.enum(['supplier', 'external', 'own']), issuer: optional, existingNumber: z.string().trim().max(100), issuedRevision: optional, fileId: id.nullable(), concernsRisk: z.boolean(), validUntil: z.iso.date().nullable() });
const decision = z.strictObject({ basedOn: z.string().max(200), reason: main });
const template = z.strictObject({ name: main, purpose: optional, blocks: z.array(z.discriminatedUnion('type', [
  z.strictObject({ id: id.nullable(), type: z.literal('heading'), text: line, level: z.union([z.literal(1), z.literal(2)]) }),
  z.strictObject({ id: id.nullable(), type: z.literal('fixed'), content: fixed }),
  z.strictObject({ id: id.nullable(), type: z.literal('text'), label: line, help: line, required: z.boolean() }),
  z.strictObject({ id: id.nullable(), type: z.literal('table'), table: z.string().max(100) }),
])).max(200) });
const document = z.strictObject({ productItemId: id, templateRevisionId: id, title: main, existingNumber: z.string().trim().max(100), texts: z.array(z.strictObject({ blockId: id, content: text })).max(200) });
const short = z.string().trim().max(300), local = z.string().trim().min(1).max(100), kinds = z.array(z.string().max(100)).max(50);
const procedure = z.strictObject({
  kind: z.enum(['qsp', 'wi']), number: short.min(1), title: main, purpose: optional, sections: z.array(z.strictObject({ number: z.string().trim().max(20), title: short, text: z.string().trim().max(20_000) })).max(200),
  /** New questions and activities bring any identifier of their own, so that rules can name them. */
  questions: z.array(z.strictObject({ id: local, text: z.string().trim().max(1000) })).max(100),
  activities: z.array(z.strictObject({
    id: local, title: short, personDecides: z.boolean(), role: short, evidence: optional, approvals: optional, completion: optional, section: z.string().trim().max(20), dependsOn: z.array(local).max(50),
    when: z.strictObject({ match: z.enum(['any', 'all']), tests: z.array(z.discriminatedUnion('type', [z.strictObject({ type: z.literal('always') }), z.strictObject({ type: z.literal('changes'), kinds }), z.strictObject({ type: z.literal('next_to'), kinds }), z.strictObject({ type: z.literal('yes'), question: local })])).max(50) }),
  })).max(100),
});
const procedureEdit = edit(procedure);
const templateEdit = edit(template), controlledFileEdit = edit(controlledFile), documentEdit = edit(document);

const pdf = ({ name, bytes }: { name: string; bytes: Uint8Array }) => new StreamableFile(bytes, { type: 'application/pdf', disposition: `inline; filename="${name}"` });

/** Templates, documents and controlled files. */
@ApiBearerAuth()
@Controller()
export class DocumentsController extends RecordRoutes {
  constructor(@Inject(Services) s: Services) { super(s); }

  @Get('document-templates') templates() { return this.listOf(this.s.documents.templates); }
  @Post('document-templates') createTemplate(@CurrentSession() u: Session, @Body({ schema: template }) b: z.infer<typeof template>) { return this.s.uow.run(u.actor, (tx) => this.s.documents.createTemplate(tx, b)); }
  @Put('document-templates/drafts/:id') @HttpCode(204) editTemplate(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: templateEdit }) b: z.infer<typeof templateEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.documents.editTemplate(tx, r, b.content, b.basedOn, b.reason)); }

  @Get('procedures') procedures() { return this.listOf(this.s.procedures.procedures); }
  @Get('procedures/record-kinds') recordKinds() { return recordKinds.map((type) => ({ type, name: typeName(type) })); }
  @Post('procedures') createProcedure(@CurrentSession() u: Session, @Body({ schema: procedure }) b: z.infer<typeof procedure>) { return this.s.uow.run(u.actor, (tx) => this.s.procedures.create(tx, withIdentifiers(b))); }
  @Put('procedures/drafts/:id') @HttpCode(204) editProcedure(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: procedureEdit }) b: z.infer<typeof procedureEdit>) { return this.s.uow.run(u.actor, (tx) => this.s.procedures.edit(tx, r, withIdentifiers(b.content), b.basedOn, b.reason)); }

  @Get('document-tables') tables() { return this.s.documents.tables(); }

  @Get('documents') async documents() { return (await this.listOf(this.s.documents.documents)).map((d) => ({ ...d, oldNumber: ((d.open ?? d.released)!.content as z.infer<typeof document>).existingNumber || null })); }
  @Post('documents') createDocument(@CurrentSession() u: Session, @Body({ schema: document }) b: z.infer<typeof document>) { return this.s.documents.create(u.actor, b); }
  @Put('documents/drafts/:id') @HttpCode(204) editDocument(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: documentEdit }) b: z.infer<typeof documentEdit>) { return this.s.documents.edit(u.actor, r, b.content, b.basedOn, b.reason); }
  /** One revision as it reads. */
  @Get('controlled-files') async controlledFiles() { return (await this.listOf(this.s.controlledFiles.files)).map((d) => ({ ...d, oldNumber: ((d.open ?? d.released)!.content as z.infer<typeof controlledFile>).existingNumber || null })); }
  @Get('controlled-files/expired') expiredFiles() { return this.s.uow.read((db) => this.s.controlledFiles.expired(db)); }
  @Post('controlled-files') createControlledFile(@CurrentSession() u: Session, @Body({ schema: controlledFile }) b: z.infer<typeof controlledFile>) { return this.createOne(u, this.s.controlledFiles.files, b); }
  @Put('controlled-files/drafts/:id') @HttpCode(204) editControlledFile(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: controlledFileEdit }) b: z.infer<typeof controlledFileEdit>) { return this.editDraft(u, this.s.controlledFiles.files, r, b); }

  @Get('documents/outdated') outdated() { return this.s.uow.read((db) => this.s.documents.outdated(db)); }
  @Get('documents/revisions/:id/updates') updates(@Param('id', { schema: id }) r: string) { return this.s.uow.read((db) => this.s.documents.updates(db, r)); }
  @Post('documents/revisions/:id/updates/decisions') @HttpCode(204) decide(@CurrentSession() u: Session, @Param('id', { schema: id }) r: string, @Body({ schema: decision }) b: z.infer<typeof decision>) { return this.s.uow.run(u.actor, (tx) => this.s.documents.noUpdateNeeded(tx, r, b)); }
  @Get('documents/revisions/:id/outline') outline(@Param('id', { schema: id }) r: string) { return this.s.uow.read((db) => this.s.documents.outline(db, r)); }

  /** PDFs. A document that waits for signatures is opened only through its package. */
  @Get('pdfs/drafts/:id') async draftPdf(@Param('id', { schema: id }) r: string) { return pdf(await this.s.documents.draftPdf(r)); }
  @Get('pdfs/documents/:id') async documentPdf(@Param('id', { schema: id }) r: string) { return pdf(await this.s.documents.pdf(r)); }
  @Get('pdfs/documents/:id/signatures') async documentSignatures(@Param('id', { schema: id }) r: string) { return pdf(await this.s.documents.signaturePage({ revisionId: r })); }
  @Get('pdfs/packages/:id/signatures') async packageSignatures(@Param('id', { schema: id }) p: string) { return pdf(await this.s.documents.signaturePage({ packageId: p })); }
  @Get('pdfs/packages/:id/documents/:revision') async packagePdf(@Param('id', { schema: id }) p: string, @Param('revision', { schema: id }) r: string) { return pdf(await this.s.documents.packagePdf(p, r)); }

  /** The only uploaded files shown in the browser. They are proven to be pictures first; everything else is a download. */
  @Get('pictures/:id') @Header('X-Content-Type-Options', 'nosniff') @Header('Content-Security-Policy', "default-src 'none'; sandbox") @Header('Cache-Control', 'no-store')
  async picture(@Param('id', { schema: id }) fileId: string) { const { info, bytes } = await this.s.documents.picture(fileId); return new StreamableFile(bytes, { type: info.type, disposition: 'inline' }); }

  @Get('numbers/:key') async number(@Param('key', { schema: key }) number: string) {
    const found = await this.s.uow.read((db) => findByNumber(db, number));
    if (!found) throw new NotFoundException(`there is no record ${number}`);
    return found;
  }
}
