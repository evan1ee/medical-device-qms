import { S3Client } from '@aws-sdk/client-s3';
import pg from 'pg';
import { auditPackageFiles, draftFiles } from '@qms/change';
import { frozenFiles } from '@qms/documents';
import { AuditDigest, FileChecks, recordNightlyRun, S3DigestStore, S3FileStore, scanningFrom, UnitOfWork, utcDay } from '@qms/kernel';
import { backUp, backups, BackupStore, restore } from './backup.ts';
import { checkInstallation } from './check-installation.ts';

// Usage: main.js nightly       every night: the next four, one after another, even if one fails. The Overview shows the result
//        main.js seal          once a day, after midnight UTC or later
//        main.js verify        checks the sealed audit trail
//        main.js check-files   checks all stored files, after the scanner has loaded new signatures
//        main.js backup        copies the database and all files to the backup storage
//        main.js check-installation   compares this installation with what is intended, for the validation report
//        main.js backups       lists the backups
//        main.js restore [backup]   into an empty database; the newest backup if none is named
// A non-zero exit code means that someone must look.
const need = (name: string): string => { const v = process.env[name]; if (!v) throw new Error(`${name} is not set`); return v; };
type Storage = 'DIGEST' | 'FILE' | 'BACKUP';
const s3 = (use: Storage) => new S3Client({ endpoint: need(`${use}_S3_ENDPOINT`), region: need(`${use}_S3_REGION`), forcePathStyle: true, credentials: { accessKeyId: need(`${use}_S3_KEY`), secretAccessKey: need(`${use}_S3_SECRET`) } });
const days = (name: string, usual?: string) => { const n = Number(process.env[name] || usual || need(name)); if (!(n > 0)) throw new Error(`${name} must be a number of days`); return n; };
const fileStore = () => new S3FileStore(s3('FILE'), need('FILE_S3_BUCKET'));
const digestStore = () => new S3DigestStore(s3('DIGEST'), need('DIGEST_S3_BUCKET'), days('DIGEST_RETENTION_DAYS'));
const backupStore = () => new BackupStore(s3('BACKUP'), need('BACKUP_S3_BUCKET'), days('BACKUP_RETENTION_DAYS', '35'));

/** Each job uses its own database account: only the application's can write, and only the sealing one can lock the audit trail. */
async function withDatabase<T>(url: string, work: (pool: pg.Pool) => Promise<T>): Promise<T> { const pool = new pg.Pool({ connectionString: need(url) }); try { return await work(pool); } finally { await pool.end(); } }
const withDigest = <T>(work: (digest: AuditDigest) => Promise<T>) => withDatabase('SEALER_DATABASE_URL', (pool) => work(new AuditDigest(pool, digestStore())));

/** What a job did, and what someone must look at. */
type Result = { done?: string; problems?: string };
const jobs = {
  seal: () => withDigest(async (digest): Promise<Result> => {
    const d = await digest.seal(utcDay(new Date()));
    return { done: `Sealed ${d.count} audit entries for ${d.day}.` };
  }),
  verify: () => withDigest(async (digest): Promise<Result> => {
    const problems = await digest.verify(utcDay(new Date(Date.now() - 86_400_000)));
    return problems.length ? { problems: `AUDIT TRAIL PROBLEMS\n${problems.join('\n')}` } : { done: 'The sealed audit trail is intact.' };
  }),
  'check-files': () => withDatabase('DATABASE_URL', async (pool): Promise<Result> => {
    const scanning = scanningFrom(process.env); if (!scanning) throw new Error('CLAMAV_HOST is not set');
    const { files, clean, problems, newlyBlocked } = await new FileChecks(new UnitOfWork(pool), fileStore(), scanning).run({ kind: 'system', name: 'Nightly file check' }, async (db) => [...(await frozenFiles(db)), ...(await auditPackageFiles(db)), ...(await draftFiles(db))]);
    return {
      done: scanning === 'off' ? `Checked ${files} files, ${clean} are unchanged. Malware scanning is off.` : `Checked ${files} files, ${clean} are clean.`,
      problems: [...(newlyBlocked.length ? [`MALWARE FOUND, NOW BLOCKED: ${newlyBlocked.join(', ')}`] : []), ...(problems.length ? [`NOT CHECKED\n${problems.join('\n')}`] : [])].join('\n'),
    };
  }),
  backup: () => withDatabase('BACKUP_DATABASE_URL', async (pool): Promise<Result> => {
    const b = await backUp({ address: need('BACKUP_DATABASE_URL'), pool, files: fileStore(), store: backupStore() });
    return { done: `Backup ${b.name}: the database and ${b.files} files, ${b.added} of them new.`, problems: b.problems.length ? `NOT BACKED UP\n${b.problems.join('\n')}` : '' };
  }),
  'check-installation': async (): Promise<Result> => {
    const checks = await checkInstallation({ app: need('DATABASE_URL'), sealer: need('SEALER_DATABASE_URL'), backup: need('BACKUP_DATABASE_URL') }, () => scanningFrom(process.env)), bad = checks.filter((c) => !c.ok).length;
    return { done: `Checked ${new Date().toISOString()}\n${checks.map((c) => `${c.ok ? 'OK     ' : 'WRONG  '}${c.what}: ${c.found}`).join('\n')}`, problems: bad ? `${bad} OF ${checks.length} POINTS ARE WRONG` : '' };
  },
  backups: async (): Promise<Result> => ({ done: (await backups(backupStore())).join('\n') || 'There is no backup.' }),
  restore: async (): Promise<Result> => {
    const digests = process.env.DIGEST_S3_ENDPOINT ? digestStore() : undefined;
    const r = await restore({ address: need('RESTORE_DATABASE_URL'), files: fileStore(), store: backupStore(), name: process.argv[3], digests });
    const seal = !digests ? 'THE AUDIT TRAIL WAS NOT CHECKED, because the DIGEST_ settings are missing.'
      : r.lostDays.length ? `Entries sealed on ${r.lostDays.join(', ')} are newer than the backup and lost. Seal to a new storage bucket from now on and keep the old one.` : 'The sealed audit trail is intact.';
    return { done: r.problems.length ? '' : `Restored ${r.name}: the database and ${r.files} files. Every file matches its hash.\n${seal}`, problems: r.problems.length ? `RESTORED ${r.name} WITH PROBLEMS\n${r.problems.join('\n')}\n${seal}` : '' };
  },
} satisfies Record<string, () => Promise<Result>>;

async function nightly(): Promise<Result> {
  const outcomes: { job: string; ok: boolean; message: string }[] = [];
  for (const job of ['seal', 'verify', 'check-files', 'backup'] as const) {
    try {
      if (job === 'seal' && (await withDigest((d) => d.isSealed(utcDay(new Date()))))) { outcomes.push({ job, ok: true, message: 'Today was already sealed.' }); continue; }
      const { done, problems } = await jobs[job]();
      outcomes.push({ job, ok: !problems, message: [problems, done].filter(Boolean).join('\n') });
    } catch (error) { outcomes.push({ job, ok: false, message: error instanceof Error ? error.message : String(error) }); }
  }
  await withDatabase('DATABASE_URL', (pool) => recordNightlyRun(new UnitOfWork(pool), outcomes));
  const lines = (ok: boolean) => outcomes.filter((o) => o.ok === ok).map((o) => `${o.job}: ${o.message}`).join('\n');
  return { done: lines(true), problems: lines(false) };
}

const commands: Record<string, () => Promise<Result>> = { nightly, ...jobs };
const command = commands[process.argv[2] ?? ''];
if (!command) throw new Error(`use one of: ${Object.keys(commands).join(', ')}`);
const { done, problems } = await command();
if (done) console.log(done);
if (problems) { console.error(problems); process.exitCode = 1; }
