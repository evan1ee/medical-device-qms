import { createHmac } from 'node:crypto';

/** What an authenticator app shows for this secret. Written apart from the QMS, so that a mistake there is noticed. */
export function appCode(secret: string, at = Date.now()): string {
  let bits = ''; for (const c of secret) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Math.floor(at / 30_000).toString(16).padStart(16, '0'), mac = createHmac('sha1', key).update(Buffer.from(counter, 'hex')).digest('hex');
  const from = parseInt(mac.at(-1)!, 16) * 2, number = parseInt(mac.slice(from, from + 8), 16) & 0x7fffffff;
  return number.toString().slice(-6).padStart(6, '0');
}
