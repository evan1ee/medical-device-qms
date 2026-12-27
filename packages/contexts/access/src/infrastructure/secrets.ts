import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

const N = 2 ** 17, r = 8, p = 1;
const derive = (password: string, salt: Buffer, n: number, blockSize: number, parallel: number) => new Promise<Buffer>((resolve, reject) =>
  scrypt(password.normalize('NFKC'), salt, 32, { N: n, r: blockSize, p: parallel, maxmem: 256 * n * blockSize }, (e, key) => (e ? reject(e) : resolve(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${(await derive(password, salt, N, r, p)).toString('base64')}`;
}
export async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [, n, blockSize, parallel, salt, key] = stored.split('$');
  return timingSafeEqual(Buffer.from(key!, 'base64'), await derive(password, Buffer.from(salt!, 'base64'), Number(n), Number(blockSize), Number(parallel)));
}
/** Checked when a username does not exist, so that the answer takes the same time. */
export const decoyHash = await hashPassword(randomBytes(16).toString('hex'));

export const newToken = (): string => randomBytes(32).toString('base64url');
export const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');

/** For one sign-in only. It has no characters that look alike, because someone reads it out. */
export const temporaryPassword = (): string => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('')).join('-');

// --- Sign-in codes (RFC 6238, as authenticator apps expect them: SHA-1, 6 digits, 30 seconds) ---
export const newAppSecret = (): Buffer => randomBytes(20);
export const stepAt = (at: Date): number => Math.floor(at.getTime() / 30_000);
export function codeAt(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest(), from = mac[19]! & 15;
  return String((mac.readUInt32BE(from) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
/** The step this code belongs to. One step before and after count too, because phones and people are not exactly on time. */
export function stepOf(secret: Buffer, code: string, at: Date): number | undefined {
  const given = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(given)) return undefined;
  return [-1, 0, 1].map((d) => stepAt(at) + d).find((step) => timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(given)));
}
/** How apps take a secret that is typed in. */
export function base32(bytes: Buffer): string {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g)!.map((b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(b.padEnd(5, '0'), 2)]).join('');
}

/** `owner` ties the secret to one account, so that nobody can copy it to another one in the database. */
export function encrypt(key: Buffer, plain: Buffer, owner: string): string {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(owner));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString('base64')).join('$');
}
export function decrypt(key: Buffer, stored: string, owner: string): Buffer {
  const [iv, tag, body] = stored.split('$').map((x) => Buffer.from(x, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', key, iv!, { authTagLength: 16 }).setAAD(Buffer.from(owner)).setAuthTag(tag!);
  return Buffer.concat([decipher.update(body!), decipher.final()]);
}
