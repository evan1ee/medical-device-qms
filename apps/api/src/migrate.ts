import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { z } from 'zod';
import { migrateDatabase } from '@qms/kernel';

// Uses the owner account, which the running application never has.
const { MIGRATION_DATABASE_URL } = z.object({ MIGRATION_DATABASE_URL: z.url() }).parse(process.env);
const pool = new pg.Pool({ connectionString: MIGRATION_DATABASE_URL });
try {
  await migrateDatabase(pool, fileURLToPath(new URL('../../../db/migrations', import.meta.url)));
  console.log('The database is up to date.');
} finally { await pool.end(); }
