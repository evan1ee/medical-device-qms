import pg from 'pg';
import { z } from 'zod';
import { appCodeKey } from './app-code-key.ts';
import { Services } from './services.ts';

// Usage: app-key.js USERNAME "who runs this and why"
// Only for the case that nobody else in the approver list for Quality can give a key (ACC-4). Deliberately not part of the API: it needs access to the server.
const { DATABASE_URL, APP_CODE_KEY } = z.object({ DATABASE_URL: z.url(), APP_CODE_KEY: appCodeKey }).parse(process.env);
const [username, reason] = process.argv.slice(2);
const pool = new pg.Pool({ connectionString: DATABASE_URL });
try {
  if (!username || !reason) throw new Error('usage: app-key.js USERNAME "who runs this and why"');
  const key = await new Services(pool, undefined, undefined, undefined, undefined, APP_CODE_KEY).appCodes.giveKeyOnServer(username, reason);
  console.log(`Give this key for setting up the app to its owner in person. It is not shown again.\n${key}`);
} catch (error) {
  console.error(`No key given: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally { await pool.end(); }
