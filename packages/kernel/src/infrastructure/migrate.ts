import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';

/**
 * Brings the database up to date, with the owner's account. Afterwards the backup account may read everything the QMS keeps.
 * This is done here and not in a migration, so that a later table can't be forgotten.
 */
export async function migrateDatabase(pool: pg.Pool, migrationsFolder: string): Promise<void> {
  await migrate(drizzle(pool), { migrationsFolder });
  const { rows } = await pool.query<{ name: string }>(`select quote_ident(nspname) as name from pg_namespace where nspname = 'drizzle' or exists (select 1 from aclexplode(nspacl) a where a.grantee = 'qms_app'::regrole)`);
  for (const { name } of rows) await pool.query(`grant usage on schema ${name} to qms_backup; grant select on all tables in schema ${name} to qms_backup; grant select on all sequences in schema ${name} to qms_backup`);
}
