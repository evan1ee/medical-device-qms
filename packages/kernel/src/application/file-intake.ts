import { createHash } from 'node:crypto';
import { DomainError, ensure } from '../domain/errors.ts';
import type { Actor, UnitOfWork } from '../infrastructure/unit-of-work.ts';
import type { WorkPermissions } from './ports.ts';

/** `signatures` names the scanner and its signature version. */
export type ScanResult =
  | { result: 'clean'; signatures: string }
  | { result: 'malware'; signatures: string; finding: string }
  /** Something about this file prevents a full check, such as a password or macros. */
  | { result: 'refused'; reason: string }
  /** The scanner itself cannot be relied on now. */
  | { result: 'unavailable'; reason: string };
export interface FileScanner { scan(bytes: Uint8Array): Promise<ScanResult> }
/** Off is a deliberate setting of the installation (ADR-026). A missing scanner is not the same: then no file is accepted. */
export type Scanning = FileScanner | 'off';

/** Keeps file contents. A key is written once and never replaced. */
export interface FileStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
}

declare const accepted: unique symbol;
/** Only FileIntake makes one, so no file can be stored or read without passing it. `malwareChecked` is false only while scanning is off. */
export type AcceptedFile = { readonly name: string; readonly bytes: Uint8Array; readonly sha256: string; readonly malwareChecked: boolean; readonly [accepted]: true };

export const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The only way for an uploaded file into the system (ADR-020). */
export class FileIntake {
  readonly #uow: UnitOfWork;
  readonly #scanner: Scanning | undefined;
  readonly #permissions: WorkPermissions;
  constructor(uow: UnitOfWork, scanner: Scanning | undefined, permissions: WorkPermissions) { this.#uow = uow; this.#scanner = scanner; this.#permissions = permissions; }

  /** FIL-1: only a clear, clean result lets a file in, unless scanning is off. FIL-2: malware is refused and recorded, but never stored. */
  async check(actor: Actor, use: 'evidence' | 'import', name: string, bytes: Uint8Array): Promise<AcceptedFile> {
    await this.#uow.read((db) => this.#permissions.ensure({ db, actor }, 'contributor', ...(use === 'evidence' ? (['tester'] as const) : [])));
    ensure(bytes.length > 0, 'the file is empty');
    if (this.#scanner === 'off') return { name, bytes, sha256: sha256Of(bytes), malwareChecked: false } as AcceptedFile;
    ensure(this.#scanner, 'malware scanning is not set up on this system, so no file can be accepted', 'FIL-1');
    const scan = await this.#scanner.scan(bytes), sha256 = sha256Of(bytes);
    if (scan.result === 'malware') {
      await this.#uow.run(actor, (tx) => tx.audit({ action: 'file with malware refused', objectType: 'refused file', objectId: sha256, after: { name, use, size: bytes.length, sha256, finding: scan.finding, signatures: scan.signatures } }));
      throw new DomainError(`the scanner found malware (${scan.finding}), so the file was not stored; tell IT`, { rule: 'FIL-2' });
    }
    if (scan.result === 'refused') throw new DomainError(`the file cannot be accepted: ${scan.reason}`, { rule: 'FIL-1' });
    if (scan.result === 'unavailable') throw new DomainError(`files cannot be checked for malware right now, so none is accepted; tell IT: ${scan.reason}`, { rule: 'FIL-1' });
    return { name, bytes, sha256, malwareChecked: true } as AcceptedFile;
  }
}
