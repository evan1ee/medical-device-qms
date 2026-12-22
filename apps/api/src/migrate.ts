import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { z } from 'zod';

// Uses the owner account, which the running application never has.
const { MIGRATION_DATABASE_URL } = z.object({ MIGRATION_DATABASE_URL: z.url() }).parse(process.env);
const pool = new pg.Pool({ connectionString: MIGRATION_DATABASE_URL });
try {
  await migrate(drizzle(pool), { migrationsFolder: fileURLToPath(new URL('../../../db/migrations', import.meta.url)) });
  console.log('The database is up to date.');
} finally { await pool.end(); }
