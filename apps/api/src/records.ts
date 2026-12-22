import { z } from 'zod';
import type { Content, ControlledContent } from '@qms/kernel';
import type { Session } from './http.ts';
import type { Services } from './services.ts';

export const id = z.uuid();
// Drafts may be incomplete. What is missing is reported before release, so only the identifying field is required here.
export const main = z.string().trim().min(1).max(5000), optional = z.string().trim().max(5000);
export const decimal = z.string().regex(/^-?\d{1,12}(\.\d{1,9})?$/, 'write a number such as 25.5').nullable();
export const edit = <T extends z.ZodType>(content: T) => z.strictObject({ content, basedOn: z.string().max(100), reason: z.string().max(2000).optional() });

/** Files are always downloaded, never shown in the browser, because they are untrusted. */
export const attachment = (name: string) => ({ type: 'application/octet-stream', disposition: `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}` });

/** What every controller for controlled records shares. */
export abstract class RecordRoutes {
  constructor(protected readonly s: Services) {}
  protected listOf<C extends Content>(kind: ControlledContent<C>) { return this.s.uow.read((db) => kind.list(db)); }
  protected createOne<C extends Content>(u: Session, kind: ControlledContent<C>, content: C) { return this.s.uow.run(u.actor, (tx) => kind.create(tx, content)); }
  protected editDraft<C extends Content>(u: Session, kind: ControlledContent<C>, revisionId: string, b: { content: C; basedOn: string; reason?: string | undefined }) { return this.s.uow.run(u.actor, (tx) => kind.edit(tx, revisionId, b.content, b.basedOn, b.reason)); }
}
