// Spike 1: local accounts and re-authentication for each signature.
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type pg from 'pg';
import { contentHash, sha256 } from '../lib/hash.ts';

const kdf = promisify(scrypt) as (p: string, salt: Buffer, len: number, o: object) => Promise<Buffer>;
const PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const MAX_FAILURES = 5;
export type Meaning = 'authored' | 'reviewed' | 'approved';

export const schema = `
  create table users (
    id uuid primary key, username text unique not null, full_name text not null,
    password_hash text not null, must_change_password boolean not null, failed_attempts int not null default 0);
  create table packages (id uuid primary key, content jsonb not null);
  create table signing_grants (
    token_hash text primary key, user_id uuid not null references users, package_id uuid not null references packages,
    content_hash text not null, meaning text not null, expires_at timestamptz not null, used_at timestamptz);
  create table signatures (
    id uuid primary key, package_id uuid not null references packages, user_id uuid not null references users,
    signer_name text not null, meaning text not null, content_hash text not null, signed_at timestamptz not null default now());
`;

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await kdf(password, salt, 32, PARAMS)).toString('hex')}`;
}
async function matches(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(Buffer.from(hash, 'hex'), await kdf(password, Buffer.from(salt, 'hex'), 32, PARAMS));
}

export class Signing {
  db: pg.Pool;
  constructor(db: pg.Pool) { this.db = db; }

  async adminCreateUser(username: string, fullName: string, temporaryPassword: string) {
    const id = randomUUID();
    await this.db.query('insert into users values ($1,$2,$3,$4,true)', [id, username, fullName, await hashPassword(temporaryPassword)]);
    return id;
  }
  async adminResetPassword(userId: string, temporaryPassword: string) {
    await this.db.query('update users set password_hash=$2, must_change_password=true, failed_attempts=0 where id=$1',
      [userId, await hashPassword(temporaryPassword)]);
  }
  async changePassword(username: string, current: string, next: string) {
    const user = await this.verify(username, current);
    await this.db.query('update users set password_hash=$2, must_change_password=false where id=$1', [user.id, await hashPassword(next)]);
  }

  private async verify(username: string, password: string) {
    // Count the attempt first, in one statement, so parallel guesses cannot pass the limit.
    const { rows: [user] } = await this.db.query(
      'update users set failed_attempts=failed_attempts+1 where username=$1 and failed_attempts<$2 returning *', [username, MAX_FAILURES]);
    if (!user || !(await matches(password, user.password_hash))) throw new Error('credentials rejected');
    await this.db.query('update users set failed_attempts=0 where id=$1', [user.id]);
    return user;
  }

  // "Confirm identity for one signature." An OIDC version would issue the same grant.
  async confirmIdentity(sessionUserId: string, username: string, password: string, packageId: string, shownHash: string, meaning: Meaning) {
    const user = await this.verify(username, password);
    if (user.id !== sessionUserId) throw new Error('signer is not the signed-in user');
    if (user.must_change_password) throw new Error('temporary password cannot sign');
    const token = randomBytes(32).toString('base64url');
    await this.db.query(`insert into signing_grants values ($1,$2,$3,$4,$5, now() + interval '2 minutes')`,
      [sha256(token), user.id, packageId, shownHash, meaning]);
    return token;
  }

  async sign(sessionUserId: string, token: string) {
    const c = await this.db.connect();
    try {
      await c.query('begin');
      const { rows: [grant] } = await c.query(
        `update signing_grants set used_at=now() where token_hash=$1 and user_id=$2 and used_at is null and expires_at>now() returning *`,
        [sha256(token), sessionUserId]);
      if (!grant) throw new Error('signing grant rejected');
      const { rows: [pkg] } = await c.query('select content from packages where id=$1 for update', [grant.package_id]);
      if (contentHash(pkg.content) !== grant.content_hash) throw new Error('content changed since it was shown');
      await c.query(`insert into signatures (id, package_id, user_id, signer_name, meaning, content_hash)
        select $1,$2,id,full_name,$3,$4 from users where id=$5`, [randomUUID(), grant.package_id, grant.meaning, grant.content_hash, sessionUserId]);
      await c.query('commit');
    } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  }

  async countingSignatures(packageId: string) {
    const { rows: [pkg] } = await this.db.query('select content from packages where id=$1', [packageId]);
    const { rows } = await this.db.query('select * from signatures where package_id=$1', [packageId]);
    return { all: rows.length, counting: rows.filter((r) => r.content_hash === contentHash(pkg.content)).length };
  }
}
