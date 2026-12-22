/**
 * Reads the structure of a PNG or JPG file. Browsers show a damaged picture as an empty area without any error
 * (trial 3), so a cut-off file must be found here. Damage inside the data of a complete JPG cannot be found this way.
 */
export type PictureInfo = { type: 'image/png' | 'image/jpeg'; width: number; height: number };
/** Larger pictures use too much memory when a PDF is made. */
export const maxPixels = 60_000_000;

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc(bytes: Uint8Array): number { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function png(bytes: Uint8Array, view: DataView): PictureInfo | null {
  let info: PictureInfo | null = null, data = false;
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at), end = at + 12 + length;
    if (end > bytes.length || view.getUint32(end - 4) !== crc(bytes.subarray(at + 4, end - 4))) return null;
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (at === 8) { if (name !== 'IHDR' || length !== 13) return null; info = { type: 'image/png', width: view.getUint32(at + 8), height: view.getUint32(at + 12) }; }
    if (name === 'IDAT') data = true;
    if (name === 'IEND') return data ? info : null;
    at = end;
  }
  return null;
}
function jpeg(bytes: Uint8Array, view: DataView): PictureInfo | null {
  let info: PictureInfo | null = null, data = false;
  for (let at = 2; at + 2 <= bytes.length;) {
    if (bytes[at] !== 0xff) { if (!data) return null; at++; continue; } // Picture data follows its header until the next marker.
    const marker = bytes[at + 1]!;
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xd9) return data ? info : null;
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) { if (!data) return null; at += 2; continue; }
    if (at + 4 > bytes.length) return null;
    const length = view.getUint16(at + 2);
    if (length < 2 || at + 2 + length > bytes.length) return null;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) { if (length < 8) return null; info ??= { type: 'image/jpeg', width: view.getUint16(at + 7), height: view.getUint16(at + 5) }; }
    if (marker === 0xda) data = true;
    at += 2 + length;
  }
  return null;
}
/** Null if the file is not a complete PNG or JPG picture. The name of the file plays no role. */
export function readPicture(bytes: Uint8Array): PictureInfo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);
  const info = starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ? png(bytes, view) : starts(0xff, 0xd8) ? jpeg(bytes, view) : null;
  return info && info.width > 0 && info.height > 0 ? info : null;
}
