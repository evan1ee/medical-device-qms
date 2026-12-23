import { connect } from 'node:net';
import { crc32, deflateRawSync, constants, inflateRawSync } from 'node:zlib';
import type { FileScanner, ScanResult, Scanning } from '../application/file-intake.ts';

const maxAgeDays = 3, day = 86_400_000;
/** ClamAV skips archive content above 2 GB and still answers "OK", whatever its settings say. */
const clamAvCeiling = 2_000_000_000;
const tooLarge = 'it is too large, or unpacks to too much, to be checked fully';
const refusals: [RegExp, string][] = [
  [/^Heuristics\.Encrypted\./, 'it is protected with a password, so it cannot be checked; save it without a password'],
  [/^Heuristics\.OLE2\.ContainsMacros/, 'it contains macros; save a copy without macros or as PDF, and name the original as its origin'],
  [/^Heuristics\.Limits\.Exceeded/, tooLarge],
];

/**
 * Talks to ClamAV's clamd over TCP. ClamAV treats much of what it cannot check as clean unless it is set up strictly
 * (deploy/clamav/clamd.conf). So each time it loads new signatures, harmless test files must show that it reports every case.
 */
export class ClamAv implements FileScanner {
  readonly #address: { host: string; port: number };
  readonly #timeout: number;
  #proven: string | undefined;
  constructor(address: { host: string; port: number }, timeoutMs = 180_000) { this.#address = address; this.#timeout = timeoutMs; }

  async scan(bytes: Uint8Array): Promise<ScanResult> {
    try {
      const version = await this.#ask('VERSION'), problem = signatureProblem(version, Date.now());
      if (problem) return { result: 'unavailable', reason: problem };
      if (this.#proven !== version) {
        for (const p of probes()) if (!p.expected.test(await this.#ask('INSTREAM', p.bytes))) return { result: 'unavailable', reason: `the scanner is not set up as required: it does not report ${p.name}` };
        this.#proven = version;
      }
      if (declaresTooMuch(bytes)) return { result: 'refused', reason: tooLarge };
      const answer = await this.#ask('INSTREAM', bytes);
      if (answer === 'stream: OK') return { result: 'clean', signatures: version };
      const finding = /^stream: (.+) FOUND$/.exec(answer)?.[1];
      if (!finding) return { result: 'refused', reason: /size limit exceeded/i.test(answer) ? tooLarge : 'the scanner gave no clear result' };
      const refusal = refusals.find(([pattern]) => pattern.test(finding));
      return refusal ? { result: 'refused', reason: refusal[1] } : { result: 'malware', finding, signatures: version };
    } catch {
      return { result: 'unavailable', reason: 'the scanner does not answer' };
    }
  }

  async #ask(command: 'VERSION' | 'INSTREAM', body?: Uint8Array): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = connect(this.#address), parts: Buffer[] = [];
      // clamd may answer and close before it has read everything, so an answer counts more than a write error.
      const finish = () => { const text = Buffer.concat(parts).toString('utf8'); if (text.endsWith('\0')) resolve(text.slice(0, -1).trim()); else reject(new Error('no answer from the scanner')); socket.destroy(); };
      const deadline = setTimeout(() => socket.destroy(new Error('timeout')), this.#timeout);
      socket.on('data', (d: Buffer) => parts.push(d)).on('end', finish).on('error', () => {}).on('close', () => { clearTimeout(deadline); finish(); });
      socket.write(`z${command}\0`);
      if (body) { const length = Buffer.alloc(4); length.writeUInt32BE(body.length); socket.write(length); socket.write(body); socket.write(Buffer.alloc(4)); }
    });
  }
}

/** The answer looks like "ClamAV 1.5.5/27862/Tue Dec 22 08:24:00 2026". Without official signatures it has no date. */
export function signatureProblem(version: string, now: number): string | null {
  const date = Date.parse(/^ClamAV [^/]+\/\d+\/(.+)$/.exec(version)?.[1] ?? '');
  if (Number.isNaN(date)) return 'the scanner does not say how old its signatures are';
  if (date > now + day) return 'the date of its signatures is in the future';
  return now - date > maxAgeDays * day ? `its signatures are older than ${maxAgeDays} days` : null;
}

/** Whether a ZIP file, which includes Office files, names content above the ceiling. False sizes don't help: ClamAV counts what it unpacks. */
export function declaresTooMuch(bytes: Uint8Array): boolean {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (const [mark, sizeAt, nameAt, extraFrom] of [['PK\x03\x04', 22, 26, 30], ['PK\x01\x02', 24, 28, 46]] as const) {
    for (let i = b.indexOf(mark, 0, 'latin1'); i >= 0; i = b.indexOf(mark, i + 4, 'latin1')) {
      if (i + extraFrom > b.length) break;
      const size = b.readUInt32LE(i + sizeAt);
      if (size === 0xffffffff ? zip64Size(b, i + extraFrom + b.readUInt16LE(i + nameAt), b.readUInt16LE(i + nameAt + 2)) > clamAvCeiling : size > clamAvCeiling) return true;
    }
  }
  return false;
}
function zip64Size(b: Buffer, from: number, length: number): number {
  for (let i = from; i + 12 <= Math.min(from + length, b.length); i += 4 + b.readUInt16LE(i + 2)) if (b.readUInt16LE(i) === 1) return Number(b.readBigUInt64LE(i + 4));
  return Infinity;
}

/** Harmless files, one for each case that the scanner must report. */
function probes(): { name: string; bytes: Buffer; expected: RegExp }[] {
  return [
    // The EICAR standard text. It is written backwards here, so that an antivirus does not react to this program.
    { name: 'malware', bytes: Buffer.from([...'*H+H$!ELIF-TSET-SURIVITNA-DRADNATS-RACIE$}7)CC7)^P(45XZP\\4[PA@%P!O5X'].reverse().join('')), expected: /^stream: (?!Heuristics\.).+ FOUND$/ },
    { name: 'password-protected files', bytes: zip(deflateRawSync('x'), 1, true), expected: /^stream: Heuristics\.Encrypted\./ },
    // An old Office file reduced to the parts that show a macro. It contains no macro code.
    { name: 'macros', bytes: inflateRawSync(Buffer.from(macroDocument, 'base64')), expected: /^stream: Heuristics\.OLE2\.ContainsMacros/ },
    { name: 'files that unpack to too much', bytes: zeros(430), expected: /^stream: Heuristics\.Limits\.Exceeded/ }, // Above MaxScanSize (400 MiB).
  ];
}
const macroDocument = '7ds5TsNQEIDh385mBwgOWxGuwBmQANGkASFEm4YGSu7Acg2OwA0o6MMR4BRU5BEbK0I0WCxCkf9PcmPZGmv8LM1onh/H/afbu8Ezn2zTYBJS2h/OReVRyCBG8+41hNAB1oAm0ILinSfAEpACXWABWAR6wCaw/L4E6AMrwCqwbjprZ4MWodSrcP3DyzhqAPdbvxM/IZrFb9Yw/z3iqFt+r3kOXJGSJEn6SxlxUc+3a1p/ZsRFX5xaf0uSJElfGnHCLjuMOOSIA4bss8dx5fsHxFE+h+x8s/4+5YyLHzx/QjybP1SNfwmcOzyVJEmS9M8mIYSraT91Pe1tbkyHJEmSJEmFfP9jVP4rN4/7/94A';

/** A ZIP file with one entry, "a". */
function zip(data: Buffer, size: number, encrypted = false, crc = 0): Buffer {
  const shared = Buffer.alloc(26), flags = encrypted ? 1 : 0;
  shared.writeUInt16LE(20, 0); shared.writeUInt16LE(flags, 2); shared.writeUInt16LE(8, 4); shared.writeUInt32LE(crc, 10); shared.writeUInt32LE(data.length, 14); shared.writeUInt32LE(size, 18); shared.writeUInt16LE(1, 22);
  const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), shared, Buffer.from('a')]);
  const central = Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), shared, Buffer.alloc(14), Buffer.from('a')]);
  const end = Buffer.alloc(22); end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(local.length + data.length, 16);
  return Buffer.concat([local, data, central, end]);
}
/** Many megabytes of zeros as a small ZIP file, built from repeated blocks so that it needs little memory. */
function zeros(megabytes: number): Buffer {
  const block = Buffer.alloc(1_000_000), packed = deflateRawSync(block, { finishFlush: constants.Z_FULL_FLUSH });
  let crc = 0;
  for (let i = 0; i < megabytes; i++) crc = crc32(block, crc);
  return zip(Buffer.concat([...Array<Buffer>(megabytes).fill(packed), deflateRawSync('')]), megabytes * 1_000_000, false, crc);
}

/**
 * How this installation checks files for malware. Scanning is on unless MALWARE_SCANNING=off says otherwise (ADR-026).
 * Undefined means that it is on without a scanner, so no file is accepted.
 */
export function scanningFrom(env: Record<string, string | undefined>): Scanning | undefined {
  const setting = env.MALWARE_SCANNING ?? 'on', host = env.CLAMAV_HOST, port = Number(env.CLAMAV_PORT ?? 3310);
  if (setting !== 'on' && setting !== 'off') throw new Error('MALWARE_SCANNING must be "on" or "off"');
  if (setting === 'off') { if (host) throw new Error('MALWARE_SCANNING is off, but CLAMAV_HOST names a scanner. Remove one of them.'); return 'off'; }
  if (!Number.isInteger(port)) throw new Error('CLAMAV_PORT must be a number');
  return host ? new ClamAv({ host, port }) : undefined;
}
