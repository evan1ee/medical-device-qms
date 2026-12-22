import { BadRequestException, Body, Controller, Get, Header, HttpCode, Inject, Param, Post, StreamableFile, UnprocessableEntityException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentSession, type Session } from './http.ts';
import { ExcelImport, ImportRefused } from './import/excel-import.ts';
import { templateFile } from './import/template.ts';
import { attachment, id, main } from './records.ts';
import { Services } from './services.ts';

const details = z.strictObject({ name: z.string().min(1).max(255), productItemId: id, /** Colleagues who also count as authors. */ authorIds: z.union([id, z.array(id).max(50)]).optional() });
/** The hash shows that the person saw a preview of exactly this import. */
const confirmed = details.extend({ previewHash: z.string().min(1).max(100) });
const reason = z.strictObject({ reason: main }), chosen = z.strictObject({ importId: id });
const file = () => FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 60, fieldSize: 20_000 } });
type Uploaded = { buffer: Uint8Array };
const input = (b: z.infer<typeof details>) => ({ fileName: b.name, productItemId: b.productItemId, authorIds: [b.authorIds ?? []].flat() });

/** Importing existing records from the Excel template. */
@ApiBearerAuth()
@Controller()
export class ImportController {
  readonly #excel: ExcelImport;
  constructor(@Inject(Services) private readonly s: Services) { this.#excel = new ExcelImport(s); }

  @Get('imports') list() { return this.s.uow.read((db) => this.s.imports.list(db)); }
  @Get('imports/template') @Header('Cache-Control', 'no-store')
  async template() { return new StreamableFile(await templateFile(), attachment('qms-import-template.xlsx')); }
  @Get('imports/:id') view(@Param('id', { schema: id }) importId: string) { return this.s.uow.read((db) => this.s.imports.view(db, importId)); }

  /** Shows what an import would do. It stores nothing. */
  @Post('imports/preview') @HttpCode(200) @ApiConsumes('multipart/form-data') @UseInterceptors(file())
  preview(@CurrentSession() u: Session, @Body({ schema: details }) b: z.infer<typeof details>, @UploadedFile() file?: Uploaded) {
    if (!file) throw new BadRequestException('choose a file');
    return this.#excel.preview(u.actor, input(b), file.buffer);
  }
  @Post('imports') @ApiConsumes('multipart/form-data') @UseInterceptors(file())
  async run(@CurrentSession() u: Session, @Body({ schema: confirmed }) b: z.infer<typeof confirmed>, @UploadedFile() file?: Uploaded) {
    if (!file) throw new BadRequestException('choose a file');
    try {
      return await this.#excel.run(u.actor, { ...input(b), previewHash: b.previewHash }, file.buffer);
    } catch (e) {
      if (e instanceof ImportRefused) throw new UnprocessableEntityException({ message: e.message, problems: e.problems });
      throw e;
    }
  }
  @Post('imports/:id/undo') @HttpCode(204) undo(@CurrentSession() u: Session, @Param('id', { schema: id }) importId: string, @Body({ schema: reason }) b: z.infer<typeof reason>) { return this.s.uow.run(u.actor, (tx) => this.s.imports.undo(tx, importId, b.reason)); }
  @Post('packages/:id/imports') async addToPackage(@CurrentSession() u: Session, @Param('id', { schema: id }) packageId: string, @Body({ schema: chosen }) b: z.infer<typeof chosen>) { return { added: await this.s.uow.run(u.actor, (tx) => this.s.imports.addToPackage(tx, b.importId, packageId)) }; }
  @Get('imports/:id/content') @Header('X-Content-Type-Options', 'nosniff') @Header('Content-Security-Policy', "default-src 'none'; sandbox") @Header('Cache-Control', 'no-store')
  async content(@Param('id', { schema: id }) importId: string) {
    const { imported, bytes } = await this.s.uow.read((db) => this.s.imports.download(db, importId));
    return new StreamableFile(bytes, attachment(imported.fileName));
  }
}
