import { S3Client } from '@aws-sdk/client-s3';
import pg from 'pg';
import { AuditDigest, S3DigestStore, utcDay } from '@qms/kernel';

// Usage: main.js seal     once a day, after midnight UTC or later
//        main.js verify   on a schedule; a non-zero exit code means someone must look
const need = (name: string): string => { const v = process.env[name]; if (!v) throw new Error(`${name} is not set`); return v; };
const pool = new pg.Pool({ connectionString: need('SEALER_DATABASE_URL') });
const s3 = new S3Client({ endpoint: need('DIGEST_S3_ENDPOINT'), region: need('DIGEST_S3_REGION'), forcePathStyle: true, credentials: { accessKeyId: need('DIGEST_S3_KEY'), secretAccessKey: need('DIGEST_S3_SECRET') } });
const digest = new AuditDigest(pool, new S3DigestStore(s3, need('DIGEST_S3_BUCKET'), Number(need('DIGEST_RETENTION_DAYS'))));
try {
  if (process.argv[2] === 'seal') {
    const d = await digest.seal(utcDay(new Date()));
    console.log(`Sealed ${d.count} audit entries for ${d.day}.`);
  } else if (process.argv[2] === 'verify') {
    const problems = await digest.verify(utcDay(new Date(Date.now() - 86_400_000)));
    if (problems.length) { console.error(`AUDIT TRAIL PROBLEMS\n${problems.join('\n')}`); process.exitCode = 1; } else console.log('The sealed audit trail is intact.');
  } else throw new Error('use "seal" or "verify"');
} finally { await pool.end(); }
