import pg from 'pg';
import { z } from 'zod';
import { Accounts, temporaryPassword } from '@qms/access';
import { UnitOfWork } from '@qms/kernel';

// Usage: unlock.js USERNAME "who runs this and why"
// Only for the case that every IT Admin is locked out (ACC-1). Deliberately not part of the API: it needs access to the server.
const { DATABASE_URL } = z.object({ DATABASE_URL: z.url() }).parse(process.env);
const [username, reason] = process.argv.slice(2);
const pool = new pg.Pool({ connectionString: DATABASE_URL });
try {
  if (!username || !reason) throw new Error('usage: unlock.js USERNAME "who runs this and why"');
  const password = temporaryPassword();
  await new Accounts(new UnitOfWork(pool)).unlockAdministrator(username, password, reason);
  console.log(`Unlocked. Give this temporary password to its owner in person. It is not shown again.\n${password}`);
} catch (error) {
  console.error(`Not unlocked: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally { await pool.end(); }
