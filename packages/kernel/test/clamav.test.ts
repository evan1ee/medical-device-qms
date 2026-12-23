import { createServer, type Server } from 'node:net';
import { deflateRawSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { ClamAv, declaresTooMuch, scanningFrom, signatureProblem } from '@qms/kernel';
import { eicar, startClamd } from '@qms/testing';

const text = (s: string) => Buffer.from(s);
/** A stored or deflated ZIP file with one entry. */
function zip(name: string, data: Buffer, over: { localSize?: number; centralSize?: number; extra?: Buffer } = {}): Buffer {
  const packed = deflateRawSync(data), extra = over.extra ?? Buffer.alloc(0);
  const fields = (size: number) => { const b = Buffer.alloc(26); b.writeUInt16LE(20, 0); b.writeUInt16LE(8, 4); b.writeUInt32LE(packed.length, 14); b.writeUInt32LE(size, 18); b.writeUInt16LE(name.length, 22); b.writeUInt16LE(extra.length, 24); return b; };
  const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), fields(over.localSize ?? data.length), text(name), extra, packed]);
  const central = Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), fields(over.centralSize ?? data.length), Buffer.alloc(14), text(name), extra]);
  const end = Buffer.alloc(22); end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, end]);
}

describe('FIL-1: anything but a clear, clean answer is refused', () => {
  test('signatures must have a date and be at most 3 days old', () => {
    const now = Date.parse('Tue Dec 22 08:00:00 2026');
    expect(signatureProblem('ClamAV 1.5.5/27862/Sat Dec 19 09:00:00 2026', now)).toBeNull();
    expect(signatureProblem('ClamAV 1.5.5/27862/Sat Dec 19 07:00:00 2026', now)).toMatch(/older than 3 days/);
    expect(signatureProblem('ClamAV 1.5.5/27862/Sat Dec 26 07:00:00 2026', now)).toMatch(/future/);
    for (const v of ['ClamAV 1.5.5', 'COMMAND UNAVAILABLE', 'ClamAV 1.5.5/27862/soon', '']) expect(signatureProblem(v, now)).toMatch(/does not say/);
  });
  test('content that ClamAV would skip silently is recognized in ZIP and Office files', () => {
    const zip64 = (size: bigint) => { const b = Buffer.alloc(12); b.writeUInt16LE(1, 0); b.writeUInt16LE(8, 2); b.writeBigUInt64LE(size, 4); return b; };
    expect(declaresTooMuch(zip('a', text('x')))).toBe(false);
    expect(declaresTooMuch(zip('a', text('x'), { localSize: 2_100_000_000 }))).toBe(true);
    expect(declaresTooMuch(zip('a', text('x'), { centralSize: 2_100_000_000 }))).toBe(true);
    expect(declaresTooMuch(zip('a', text('x'), { centralSize: 0xffffffff, extra: zip64(5_000_000_000n) }))).toBe(true);
    expect(declaresTooMuch(zip('a', text('x'), { centralSize: 0xffffffff }))).toBe(true);
    expect(declaresTooMuch(zip('a', text('x'), { localSize: 0xffffffff, centralSize: 0xffffffff, extra: zip64(1n) }))).toBe(false); // Some programs always write the long form.
    expect(declaresTooMuch(Buffer.from('PK\x01\x02', 'latin1'))).toBe(false);
  });

  describe('with a scripted scanner', () => {
    let server: Server | undefined;
    afterEach(() => { server?.close(); server = undefined; });
    /** Answers the version, then one line for each scan. An empty answer closes the connection. */
    const scripted = async (version: string, answers: string[]) => {
      server = createServer((s) => { s.on('error', () => {}).once('data', (d: Buffer) => { const a = d.toString('latin1').startsWith('zVERSION') ? version : answers.shift() ?? ''; if (a) s.end(`${a}\0`); else s.destroy(); }); });
      const port = await new Promise<number>((r) => server!.listen(0, '127.0.0.1', () => r((server!.address() as { port: number }).port)));
      return new ClamAv({ host: '127.0.0.1', port }, 2000);
    };
    const today = `ClamAV 1.5.5/27862/${new Date().toString().slice(0, 24)}`;
    const proof = ['stream: Eicar-Test-Signature FOUND', 'stream: Heuristics.Encrypted.Zip FOUND', 'stream: Heuristics.OLE2.ContainsMacros.VBA FOUND', 'stream: Heuristics.Limits.Exceeded.MaxScanSize FOUND'];

    test.each([
      ['stream: OK', { result: 'clean', signatures: today }],
      ['stream: Win.Bad-1 FOUND', { result: 'malware', finding: 'Win.Bad-1', signatures: today }],
      ['stream: Heuristics.Encrypted.PDF FOUND', { result: 'refused', reason: expect.stringContaining('password') }],
      ['stream: Heuristics.OLE2.ContainsMacros.XLM FOUND', { result: 'refused', reason: expect.stringContaining('macros') }],
      ['stream: Heuristics.Limits.Exceeded.MaxScanTime FOUND', { result: 'refused', reason: expect.stringContaining('too large') }],
      ['INSTREAM size limit exceeded. ERROR', { result: 'refused', reason: expect.stringContaining('too large') }],
      ['stream: Can\'t allocate memory ERROR', { result: 'refused', reason: expect.stringContaining('no clear result') }],
      ['', { result: 'unavailable', reason: expect.stringContaining('does not answer') }],
    ])('answer "%s"', async (answer, expected) => { expect(await (await scripted(today, [...proof, answer])).scan(text('x'))).toEqual(expected); });

    test.each([[0, 'malware'], [1, 'password-protected'], [2, 'macros'], [3, 'unpack']])('a scanner that misses test file %i is not used', async (i, name) => {
      expect(await (await scripted(today, proof.map((p, n) => (n === i ? 'stream: OK' : p)))).scan(text('x'))).toEqual({ result: 'unavailable', reason: expect.stringContaining(name) });
    });
    test('the test files are sent again only after new signatures', async () => {
      const scanner = await scripted(today, [...proof, 'stream: OK', 'stream: OK']);
      expect([await scanner.scan(text('x')), await scanner.scan(text('y'))].map((r) => r.result)).toEqual(['clean', 'clean']);
    });
    test('old signatures and a scanner that is down', async () => {
      expect(await (await scripted('ClamAV 1.5.5/1/Mon Jan  5 08:00:00 2026', [])).scan(text('x'))).toMatchObject({ result: 'unavailable', reason: expect.stringContaining('older') });
      server!.close(); server = undefined;
      expect(await new ClamAv({ host: '127.0.0.1', port: 1 }, 2000).scan(text('x'))).toMatchObject({ result: 'unavailable' });
    });
    test('a scanner that never answers', async () => {
      server = createServer((s) => { s.on('error', () => {}).resume(); });
      const port = await new Promise<number>((r) => server!.listen(0, '127.0.0.1', () => r((server!.address() as { port: number }).port)));
      expect(await new ClamAv({ host: '127.0.0.1', port }, 200).scan(text('x'))).toEqual({ result: 'unavailable', reason: 'the scanner does not answer' });
    });
  });
});

test('FIL-1: scanning is off only if the installation says so', () => {
  expect(scanningFrom({ MALWARE_SCANNING: 'off' })).toBe('off');
  expect(scanningFrom({})).toBeUndefined(); // On, but without a scanner, so no file is accepted.
  expect(scanningFrom({ MALWARE_SCANNING: 'on', CLAMAV_HOST: 'localhost' })).toBeInstanceOf(ClamAv);
  for (const [env, message] of [[{ MALWARE_SCANNING: '' }, /"on" or "off"/], [{ MALWARE_SCANNING: 'no' }, /"on" or "off"/], [{ MALWARE_SCANNING: 'off', CLAMAV_HOST: 'localhost' }, /Remove one/], [{ CLAMAV_HOST: 'localhost', CLAMAV_PORT: 'x' }, /number/]] as const) expect(() => scanningFrom(env)).toThrow(message);
});

// Needs ClamAV's clamd; CI always runs this. Set CLAMD to its path.
describe.skipIf(!process.env.CLAMD && !process.env.CI)('FIL-1: the real ClamAV with the settings in deploy/clamav', () => {
  let clamd: Awaited<ReturnType<typeof startClamd>>, scanner: ClamAv;
  beforeAll(async () => { clamd = await startClamd(); scanner = new ClamAv(clamd); });
  afterAll(() => clamd?.stop());

  test('clean and infected files, also inside an archive', async () => {
    expect(await scanner.scan(text('Test report'))).toMatchObject({ result: 'clean' });
    expect(await scanner.scan(eicar)).toMatchObject({ result: 'malware', finding: expect.stringContaining('EICAR') });
    expect(await scanner.scan(zip('report.txt', eicar))).toMatchObject({ result: 'malware' });
  });
  test('a file of the largest allowed size is accepted, and one that unpacks to too much is not', async () => {
    const largest = Buffer.alloc(100 * 1024 * 1024, 'a');
    expect(await scanner.scan(largest)).toMatchObject({ result: 'clean' });
    eicar.copy(largest, largest.length - eicar.length); // It is read to its end.
    expect(await scanner.scan(largest)).toMatchObject({ result: 'malware' });
    expect(await scanner.scan(zip('a', Buffer.concat([Buffer.alloc(430_000_000), eicar])))).toMatchObject({ result: 'refused', reason: expect.stringContaining('unpacks') });
  });
  test('without a signature date it is not used', async () => { expect(await new ClamAv(clamd.direct).scan(text('x'))).toMatchObject({ result: 'unavailable', reason: expect.stringContaining('how old') }); });
  test.each([
    ['password-protected', /^AlertEncryptedArchive .*/m, ''], ['macros', /^AlertOLE2Macros .*/m, ''], ['unpack', /^AlertExceedsMax .*/m, ''],
    ['unpack', /^MaxFileSize .*/m, 'MaxFileSize 100M'], // The limit that ClamAV applies without a word.
  ])('a wrong setting is noticed: %s', async (name, setting, value) => {
    const wrong = await startClamd((s) => s.replace(setting, value));
    try { expect(await new ClamAv(wrong).scan(text('x'))).toEqual({ result: 'unavailable', reason: expect.stringContaining(name) }); } finally { wrong.stop(); }
  });
});
