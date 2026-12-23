import { BadRequestException, Body, Controller, Get, Header, HttpCode, Inject, Param, PayloadTooLargeException, Post, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import { z } from 'zod';
import { approvalFunctions } from '@qms/access';
import { lastNightlyRun, maxCadBytes, maxFileBytes } from '@qms/kernel';
import { CurrentSession, type Session } from './http.ts';
import { attachment, id, main } from './records.ts';
import { Services } from './services.ts';

const hash = z.string().max(100), confirmation = z.string().max(200), reason = z.strictObject({ reason: main });
const recordSignature = z.strictObject({ contentHash: hash, confirmation });
const submission = z.strictObject({ title: z.string().min(1).max(300), recordIds: z.array(id).min(1).max(200) });
const approval = z.strictObject({ manifestHash: hash, approvalFunction: z.enum(approvalFunctions), confirmation });
const newLink = z.strictObject({ dependentRevisionId: id, recordId: id, evidenceHash: hash, rationale: main });
const assessment = z.strictObject({ evidenceHash: hash, rationale: main });
const fileDetails = z.strictObject({ name: z.string().min(1).max(255), description: main, origin: main, kind: z.enum(['cad', 'other']).default('other'), replacesFileId: id.optional(), replacementReason: main.optional() });

/** Quality records, evidence approval, evidence links and evidence files. */
@ApiBearerAuth()
@Controller()
export class EvidenceController {
  constructor(@Inject(Services) private readonly s: Services) {}

  @Get('records/:id') record(@Param('id', { schema: id }) recordId: string) {
    return this.s.uow.read(async (db) => {
      const history = await this.s.records.history(db, recordId), judged = this.s.records.handler(history.record.type).evidence !== undefined;
      return { ...history, evidence: judged ? { ...(await this.s.evidence.status(db, recordId)), usedBy: await this.s.evidence.links(db, { recordId }) } : null };
    });
  }
  @Post('records/:id/corrections') async correct(@CurrentSession() u: Session, @Param('id', { schema: id }) recordId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return { versionId: await this.s.uow.run(u.actor, (tx) => this.s.records.correct(tx, recordId, b.reason)) }; }
  @Post('records/:id/cancellation') @HttpCode(204) cancel(@CurrentSession() u: Session, @Param('id', { schema: id }) recordId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.records.cancel(tx, recordId, b.reason)); }
  @Post('record-versions/:id/signatures') @HttpCode(204) sign(@CurrentSession() u: Session, @Param('id', { schema: id }) versionId: string, @Body({ schema: recordSignature }) b: z.infer<typeof recordSignature>) { return this.s.uow.run(u.actor, (tx) => this.s.records.sign(tx, { ...b, versionId })); }

  @Get('evidence-approvals') sets() { return this.s.uow.read((db) => this.s.evidence.sets(db)); }
  @Get('evidence-approvals/:id') set(@Param('id', { schema: id }) setId: string) { return this.s.uow.read((db) => this.s.evidence.view(db, setId)); }
  @Post('evidence-approvals') async submit(@CurrentSession() u: Session, @Body({ schema: submission }) b: z.infer<typeof submission>) { return { id: await this.s.uow.run(u.actor, (tx) => this.s.evidence.submit(tx, b)) }; }
  @Post('evidence-approvals/:id/signatures') @HttpCode(204) approve(@CurrentSession() u: Session, @Param('id', { schema: id }) setId: string, @Body({ schema: approval }) b: z.infer<typeof approval>) { return this.s.uow.run(u.actor, (tx) => this.s.evidence.approve(tx, { ...b, setId })); }
  @Post('evidence-approvals/:id/return') @HttpCode(204) returnSet(@CurrentSession() u: Session, @Param('id', { schema: id }) setId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.evidence.returnSet(tx, setId, b.reason)); }

  @Get('items/:id/evidence') itemEvidence(@Param('id', { schema: id }) itemId: string) {
    return this.s.uow.read(async (db) => this.s.evidence.links(db, { dependentRevisionIds: [await this.s.items.open(db, itemId), await this.s.items.released(db, itemId)].flatMap((r) => (r ? [r.id] : [])) }));
  }
  @Get('evidence-links/suspect') suspect() { return this.s.uow.read((db) => this.s.evidence.suspect(db)); }
  @Post('evidence-links') async rely(@CurrentSession() u: Session, @Body({ schema: newLink }) b: z.infer<typeof newLink>) { return { id: await this.s.uow.run(u.actor, (tx) => this.s.evidence.rely(tx, b)) }; }
  @Post('evidence-links/:id/assessments') @HttpCode(204) assess(@CurrentSession() u: Session, @Param('id', { schema: id }) linkId: string, @Body({ schema: assessment }) b: z.infer<typeof assessment>) { return this.s.uow.run(u.actor, (tx) => this.s.evidence.assess(tx, { ...b, linkId })); }
  @Post('evidence-links/:id/removal') @HttpCode(204) unlink(@CurrentSession() u: Session, @Param('id', { schema: id }) linkId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.evidence.remove(tx, linkId, b.reason)); }

  /** Files in which malware was found after they were stored, and the last nightly check. */
  @Get('file-blocks') blocks() { return this.s.uow.read((db) => this.s.fileBlocks.overview(db)); }
  /** Seal, check of the audit trail, file check and backup. */
  @Get('nightly-run') nightlyRun() { return this.s.uow.read(lastNightlyRun); }
  @Post('file-blocks/:id/lifting') @HttpCode(204) lift(@CurrentSession() u: Session, @Param('id', { schema: id }) blockId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.fileBlocks.lift(tx, blockId, b.reason)); }

  @Get('evidence-files') files() { return this.s.uow.read((db) => this.s.files.list(db)); }
  @Post('evidence-files') @ApiConsumes('multipart/form-data') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: maxCadBytes, // Smaller limits depend on the kind of file and are checked next.
    files: 1, fields: 10, fieldSize: 20_000 } }))
  upload(@CurrentSession() u: Session, @Body({ schema: fileDetails }) b: z.infer<typeof fileDetails>, @UploadedFile() file?: { buffer: Uint8Array }) {
    if (!file) throw new BadRequestException('choose a file');
    if (b.kind !== 'cad' && file.buffer.length > maxFileBytes) throw new PayloadTooLargeException('only CAD files may be larger than 25 MB');
    return this.s.files.upload(u.actor, { ...b, cad: b.kind === 'cad' }, file.buffer);
  }
  /** Always a download, never shown in the browser, because uploaded files are untrusted. */
  @Get('evidence-files/:id/content') @Header('X-Content-Type-Options', 'nosniff') @Header('Content-Security-Policy', "default-src 'none'; sandbox") @Header('Cache-Control', 'no-store')
  async content(@Param('id', { schema: id }) fileId: string) {
    const { file, bytes } = await this.s.files.download(fileId);
    return new StreamableFile(bytes, attachment(file.name));
  }
}
