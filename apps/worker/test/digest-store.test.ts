import { CreateBucketCommand, DeleteObjectCommand, ListObjectVersionsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { S3DigestStore, type Digest } from '@qms/kernel';
import { startObjectStore } from '@qms/testing';

const digest = (day: string): Digest => ({ version: 1, day, fromId: '0', toId: '1', count: 1, entriesHash: 'v1:x', previousHash: null });

// Needs Versity S3 Gateway; CI always runs this. Set VERSITYGW to its path.
describe.skipIf(!process.env.VERSITYGW && !process.env.CI)('AUD-3: write-protected digest storage', () => {
  let server: Awaited<ReturnType<typeof startObjectStore>>, store: S3DigestStore;
  beforeEach(async () => {
    server = await startObjectStore();
    await server.s3.send(new CreateBucketCommand({ Bucket: 'digests', ObjectLockEnabledForBucket: true }));
    store = new S3DigestStore(server.s3, 'digests', 1);
    await store.put(digest('2026-01-01')); await store.put(digest('2026-01-02'));
  });
  afterEach(() => server?.stop());

  test('digests are read back in order and cannot be written twice', async () => {
    expect(await store.read()).toEqual({ digests: [digest('2026-01-01'), digest('2026-01-02')], problems: [] });
    await expect(store.put(digest('2026-01-01'))).rejects.toThrow();
  });
  test('an original cannot be deleted, even with full storage access', async () => {
    const { Versions } = await server.s3.send(new ListObjectVersionsCommand({ Bucket: 'digests' }));
    await expect(server.s3.send(new DeleteObjectCommand({ Bucket: 'digests', Key: Versions![0]!.Key, VersionId: Versions![0]!.VersionId, BypassGovernanceRetention: true }))).rejects.toThrow();
  });
  test('covering a digest is reported, and the original is still used', async () => {
    await server.s3.send(new PutObjectCommand({ Bucket: 'digests', Key: '2026-01-01.json', Body: '{"day":"forged"}' }));
    await server.s3.send(new DeleteObjectCommand({ Bucket: 'digests', Key: '2026-01-02.json' }));
    const { digests, problems } = await store.read();
    expect(digests).toEqual([digest('2026-01-01'), digest('2026-01-02')]);
    expect(problems.sort()).toEqual(['2026-01-01.json: written more than once', '2026-01-02.json: delete marker added']);
  });
});
