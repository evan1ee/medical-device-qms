import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { z } from 'zod';
import { approvalFunctions, firstSetup, temporaryPassword, workRoles } from '@qms/access';
import { Services } from './services.ts';

// Usage: npm run db:setup -- setup.json   (see docs/development.md)
const { DATABASE_URL } = z.object({ DATABASE_URL: z.url() }).parse(process.env);
const input = z.strictObject({
  appointmentRecord: z.string().min(1),
  testInstallation: z.boolean(), // Always asked for, because it can never change.
  users: z.array(z.strictObject({
    username: z.string(), fullName: z.string(), systemAdministrator: z.boolean().optional(),
    functions: z.array(z.strictObject({ approvalFunction: z.enum(approvalFunctions), capacity: z.enum(['approver', 'delegate']) })),
    workRoles: z.array(z.enum(workRoles)),
  })).min(1),
}).parse(JSON.parse(await readFile(process.argv[2] ?? 'setup.json', 'utf8')));

const pool = new pg.Pool({ connectionString: DATABASE_URL });
try {
  const services = new Services(pool);
  const users = input.users.map((u) => ({ ...u, temporaryPassword: randomBytes(12).toString('base64url'), ...(input.testInstallation ? {} : { setUpKey: temporaryPassword() }) }));
  await firstSetup(services.uow, services.approvers, { ...input, users });
  console.log('Setup complete. Give each person their temporary password. It is not shown again.');
  for (const u of users) console.log(`${u.username}  ${u.temporaryPassword}${'setUpKey' in u ? `   key for the app: ${u.setUpKey}` : ''}`);
} finally { await pool.end(); }
