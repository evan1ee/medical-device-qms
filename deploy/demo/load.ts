import { CreateBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import pg from 'pg';
import { Services } from '@qms/api';
import { migrateDatabase } from '@qms/kernel';
import { demoPassword, loadExample } from './example.ts';

// Runs at every start of the demo. It prepares an empty demo and leaves one that was already loaded as it is.
const { OWNER_DATABASE_URL, DATABASE_URL, FILE_S3_ENDPOINT, FILE_S3_REGION, FILE_S3_BUCKET, FILE_S3_KEY, FILE_S3_SECRET } = process.env as Record<string, string>;
const owner = new pg.Pool({ connectionString: OWNER_DATABASE_URL }), app = new pg.Pool({ connectionString: DATABASE_URL });
try {
  await migrateDatabase(owner, '/qms/db/migrations');
  if (!(await owner.query(`select 1 from pg_roles where rolname = 'demo_app'`)).rowCount) await owner.query(`create role demo_app login password 'demo' in role qms_app`);
  const s3 = new S3Client({ endpoint: FILE_S3_ENDPOINT!, region: FILE_S3_REGION!, forcePathStyle: true, credentials: { accessKeyId: FILE_S3_KEY!, secretAccessKey: FILE_S3_SECRET! } });
  await s3.send(new CreateBucketCommand({ Bucket: FILE_S3_BUCKET! })).catch((e: Error) => { if (!['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'].includes(e.name)) throw e; });
  // Written last, so that a demo that was loaded only halfway is noticed.
  const marker = { Bucket: FILE_S3_BUCKET!, Key: 'demo-loaded' }, complete = await s3.send(new HeadObjectCommand(marker)).then(() => true, () => false), started = (await owner.query('select 1 from kernel.installation')).rowCount;
  if (started && !complete) throw new Error('Loading stopped halfway. Remove the demo as docs/demo.md describes and start it again.');
  if (!started) { await loadExample(new Services(app)); await s3.send(new PutObjectCommand({ ...marker, Body: 'yes' })); }
  console.log(`\nThe demo is ready. Open http://localhost:3000 and sign in as ada, eva or quinn with the password ${demoPassword}.\n`);
} finally { await owner.end(); await app.end(); }
