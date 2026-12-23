import { S3Client } from '@aws-sdk/client-s3';
import pg from 'pg';
import { auditPackageFiles } from '@qms/change';
import { frozenFiles } from '@qms/documents';
import { AuditDigest, FileChecks, S3DigestStore, S3FileStore, scanningFrom, UnitOfWork, utcDay } from '@qms/kernel';

// Usage: main.js seal          once a day, after midnight UTC or later
//        main.js verify        on a schedule
//        main.js check-files   every night, after the scanner has loaded new signatures
// A non-zero exit code means that someone must look.
const need = (name: string): string => { const v = process.env[name]; if (!v) throw new Error(`${name} is not set`); return v; };
const s3 = (use: 'DIGEST' | 'FILE') => new S3Client({ endpoint: need(`${use}_S3_ENDPOINT`), region: need(`${use}_S3_REGION`), forcePathStyle: true, credentials: { accessKeyId: need(`${use}_S3_KEY`), secretAccessKey: need(`${use}_S3_SECRET`) } });
/** The digest uses its own database account, which cannot write records. The file check uses the application's. */
async function withDatabase(url: string, work: (pool: pg.Pool) => Promise<void>) { const pool = new pg.Pool({ connectionString: need(url) }); try { await work(pool); } finally { await pool.end(); } }
const withDigest = (work: (digest: AuditDigest) => Promise<void>) => withDatabase('SEALER_DATABASE_URL', (pool) => work(new AuditDigest(pool, new S3DigestStore(s3('DIGEST'), need('DIGEST_S3_BUCKET'), Number(need('DIGEST_RETENTION_DAYS'))))));

const commands: Record<string, () => Promise<void>> = {
  seal: () => withDigest(async (digest) => {
    const d = await digest.seal(utcDay(new Date()));
    console.log(`Sealed ${d.count} audit entries for ${d.day}.`);
  }),
  verify: () => withDigest(async (digest) => {
    const problems = await digest.verify(utcDay(new Date(Date.now() - 86_400_000)));
    if (problems.length) { console.error(`AUDIT TRAIL PROBLEMS\n${problems.join('\n')}`); process.exitCode = 1; } else console.log('The sealed audit trail is intact.');
  }),
  'check-files': () => withDatabase('DATABASE_URL', async (pool) => {
    const scanning = scanningFrom(process.env); if (!scanning) throw new Error('CLAMAV_HOST is not set');
    const checks = new FileChecks(new UnitOfWork(pool), new S3FileStore(s3('FILE'), need('FILE_S3_BUCKET')), scanning);
    const { files, clean, problems, newlyBlocked } = await checks.run({ kind: 'system', name: 'Nightly file check' }, async (db) => [...(await frozenFiles(db)), ...(await auditPackageFiles(db))]);
    console.log(scanning === 'off' ? `Checked ${files} files, ${clean} are unchanged. Malware scanning is off.` : `Checked ${files} files, ${clean} are clean.`);
    if (newlyBlocked.length) console.error(`MALWARE FOUND, NOW BLOCKED: ${newlyBlocked.join(', ')}`);
    if (problems.length) console.error(`NOT CHECKED\n${problems.join('\n')}`);
    if (newlyBlocked.length || problems.length) process.exitCode = 1;
  }),
};
const command = commands[process.argv[2] ?? ''];
if (!command) throw new Error(`use one of: ${Object.keys(commands).join(', ')}`);
await command();
