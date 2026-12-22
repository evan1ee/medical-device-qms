import { createHash } from 'node:crypto';
import { DomainError, ensure } from '../domain/errors.ts';
import type { Actor, UnitOfWork } from '../infrastructure/unit-of-work.ts';

/** `signatures` names the scanner and its signature version. */
export type ScanResult =
  | { result: 'clean'; signatures: string }
  | { result: 'malware'; signatures: string; finding: string }
  /** Something about this file prevents a full check, such as a password or macros. */
  | { result: 'refused'; reason: string }
  /** The scanner itself cannot be relied on now. */
  | { result: 'unavailable'; reason: string };
export interface FileScanner { scan(bytes: Uint8Array): Promise<ScanResult> }

/** Keeps file contents. A key is written once and never replaced. */
export interface FileStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
}

declare const checked: unique symbol;
/** Bytes that were found clean. Only FileIntake makes one, so nothing unchecked can be stored or read. */
export type CheckedFile = { readonly name: string; readonly bytes: Uint8Array; readonly sha256: string; readonly [checked]: true };

export const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The only way for an uploaded file into the system (ADR-020). */
export class FileIntake {
  readonly #uow: UnitOfWork;
  readonly #scanner: FileScanner | undefined;
  constructor(uow: UnitOfWork, scanner: FileScanner | undefined) { this.#uow = uow; this.#scanner = scanner; }

  /** FIL-1: only a clear, clean result lets a file in. FIL-2: malware is refused and recorded, but never stored. */
  async check(actor: Actor, use: 'evidence' | 'import', name: string, bytes: Uint8Array): Promise<CheckedFile> {
    ensure(bytes.length > 0, 'the file is empty');
    ensure(this.#scanner, 'malware scanning is not set up on this system, so no file can be accepted', 'FIL-1');
    const scan = await this.#scanner.scan(bytes), sha256 = sha256Of(bytes);
    if (scan.result === 'malware') {
      await this.#uow.run(actor, (tx) => tx.audit({ action: 'file with malware refused', objectType: 'refused file', objectId: sha256, after: { name, use, size: bytes.length, sha256, finding: scan.finding, signatures: scan.signatures } }));
      throw new DomainError(`the scanner found malware (${scan.finding}), so the file was not stored; tell IT`, { rule: 'FIL-2' });
    }
    if (scan.result === 'refused') throw new DomainError(`the file cannot be accepted: ${scan.reason}`, { rule: 'FIL-1' });
    if (scan.result === 'unavailable') throw new DomainError(`files cannot be checked for malware right now, so none is accepted; tell IT: ${scan.reason}`, { rule: 'FIL-1' });
    return { name, bytes, sha256 } as CheckedFile;
  }
}
