// Written backwards, so that an antivirus does not react to this file. It is the harmless EICAR standard test text.
export const eicar = Buffer.from([...'*H+H$!ELIF-TSET-SURIVITNA-DRADNATS-RACIE$}7)CC7)^P(45XZP\\4[PA@%P!O5X'].reverse().join(''));

/** Stands in for ClamAV. It finds the EICAR text and whatever a test adds to `known`. */
export function testScanner() {
  const known = new Map([[eicar.toString(), 'Test.EICAR']]);
  return {
    known, down: false,
    async scan(bytes: Uint8Array) {
      if (this.down) return { result: 'unavailable' as const, reason: 'the scanner does not answer' };
      const finding = [...known].find(([text]) => Buffer.from(bytes).includes(text))?.[1];
      return finding ? { result: 'malware' as const, finding, signatures: 'Test/1' } : { result: 'clean' as const, signatures: 'Test/1' };
    },
  };
}
