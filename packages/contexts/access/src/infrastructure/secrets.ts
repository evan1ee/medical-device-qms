import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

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
