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

const joined = (parts: Uint8Array[]): Uint8Array => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; };
const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
/** The rotation mark of a camera (1 to 8) from an Exif block that starts with its byte order. 1 if there is none. */
function rotation(tiff: Uint8Array): number {
  if (tiff.length < 14) return 1;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength), little = tiff[0] === 0x49, at = view.getUint32(4, little);
  if (at + 2 > tiff.length) return 1;
  for (let i = 0, entry = at + 2; i < view.getUint16(at, little) && entry + 12 <= tiff.length; i++, entry += 12) {
    if (view.getUint16(entry, little) === 0x0112) { const value = view.getUint16(entry + 8, little); return value >= 1 && value <= 8 ? value : 1; }
  }
  return 1;
}
/** An Exif block that holds nothing but the rotation. */
const onlyRotation = (value: number) => Uint8Array.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0]);

/**
 * A copy for PDFs without the private details that cameras and programs add, such as the place of a photo (trial 3b).
 * Picture data, colors and rotation stay exactly as they are. Only for files that `readPicture` accepted.
 */
export function withoutPrivateDetails(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), kept: Uint8Array[] = [];
  let turned = 1;
  if (bytes[0] === 0x89) {
    for (let at = 8; ;) {
      const end = at + 12 + view.getUint32(at), name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      if (name === 'eXIf') turned = rotation(bytes.subarray(at + 8, end - 4));
      else if (/^[A-Z]/.test(name) || ['tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'pHYs', 'sBIT'].includes(name)) kept.push(bytes.subarray(at, end));
      at = end;
      if (name === 'IEND') break;
    }
    if (turned > 1) {
      const body = joined([ascii('eXIf'), onlyRotation(turned)]), chunk = new Uint8Array(body.length + 8), out = new DataView(chunk.buffer);
      out.setUint32(0, body.length - 4); chunk.set(body, 4); out.setUint32(body.length + 4, crc(body));
      kept.splice(1, 0, chunk);
    }
    return joined([bytes.subarray(0, 8), ...kept]);
  }
  let at = 2;
  while (bytes[at + 1] !== 0xd9) {
    const start = at, marker = bytes[at + 1]!;
    if (bytes[at] !== 0xff || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) { // Picture data, up to the next real marker.
      while (!(bytes[at] === 0xff && bytes[at + 1] !== 0x00 && bytes[at + 1] !== 0xff && !(bytes[at + 1]! >= 0xd0 && bytes[at + 1]! <= 0xd7))) at++;
      kept.push(bytes.subarray(start, at));
      continue;
    }
    if (marker === 0xff) { at++; continue; }
    at += 2 + view.getUint16(at + 2);
    const segment = bytes.subarray(start, at), named = (name: string) => ascii(name).every((c, i) => segment[4 + i] === c);
    if (marker === 0xe1 && named('Exif\0\0')) turned = rotation(segment.subarray(10));
    // Of the segments programs may add, only those that change how the picture looks are kept: JFIF, color profile and Adobe color.
    const added = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (!added || (marker === 0xe0 && named('JFIF\0')) || (marker === 0xe2 && named('ICC_PROFILE\0')) || (marker === 0xee && named('Adobe'))) kept.push(segment);
  }
  if (turned > 1) { const body = joined([ascii('Exif\0\0'), onlyRotation(turned)]); kept.splice(kept[0]?.[1] === 0xe0 ? 1 : 0, 0, Uint8Array.from([0xff, 0xe1, 0, body.length + 2]), body); }
  return joined([bytes.subarray(0, 2), ...kept, Uint8Array.from([0xff, 0xd9])]);
}
