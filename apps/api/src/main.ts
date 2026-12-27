import { S3Client } from '@aws-sdk/client-s3';
import pg from 'pg';
import { z } from 'zod';
import { appCodeKey } from './app-code-key.ts';
import { createApp } from './app.ts';
import { ChromePrinter } from '@qms/documents';
import { recordVersion, S3FileStore, scanningFrom } from '@qms/kernel';
import { Services } from './services.ts';
import { softwareVersion } from './version.ts';

const env = z.object({
  FILE_S3_ENDPOINT: z.url().optional(), FILE_S3_REGION: z.string().default('eu-central-1'), FILE_S3_BUCKET: z.string().default('qms-evidence'), FILE_S3_KEY: z.string().optional(), FILE_S3_SECRET: z.string().optional(),
  CHROME_PATH: z.string().optional(), CHROME_SANDBOX: z.enum(['on', 'off']).default('on'),
  AGENT_ADDRESS: z.url().refine((u) => { const { protocol, hostname, pathname } = new URL(u); return pathname === '/mcp' && (protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname))); }, 'needs HTTPS and must end with /mcp').optional(),
  APP_CODE_KEY: appCodeKey.or(z.literal('').transform(() => undefined)).optional(),
  DATABASE_URL: z.url(), HOST: z.string().default('127.0.0.1'), PORT: z.coerce.number().int().default(3001),
}).parse(process.env);
// Without file storage everything works except evidence files and imports. Without a scanner no file is accepted, unless scanning is off (FIL-1).
const store = env.FILE_S3_ENDPOINT && env.FILE_S3_KEY && env.FILE_S3_SECRET
  ? new S3FileStore(new S3Client({ endpoint: env.FILE_S3_ENDPOINT, region: env.FILE_S3_REGION, forcePathStyle: true, credentials: { accessKeyId: env.FILE_S3_KEY, secretAccessKey: env.FILE_S3_SECRET } }), env.FILE_S3_BUCKET) : undefined;
const scanning = scanningFrom(process.env);
if (scanning === 'off') console.warn('MALWARE SCANNING IS OFF. Files are stored without a check and marked.');
const services = new Services(new pg.Pool({ connectionString: env.DATABASE_URL }), store, scanning, new ChromePrinter({ path: env.CHROME_PATH, sandbox: env.CHROME_SANDBOX === 'on' }), env.AGENT_ADDRESS, env.APP_CODE_KEY);
if (!env.APP_CODE_KEY) console.warn('APP_CODE_KEY is not set. Nobody can set up an app for sign-in codes, so an installation for official records lets nobody in.');
await recordVersion(services.uow, softwareVersion);
const app = await createApp(services);
await app.listen(env.PORT, env.HOST);
