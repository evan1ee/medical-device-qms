import { GetObjectCommand, ListObjectVersionsCommand, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import type { DigestStore } from '../application/digest.ts';
import type { Digest } from '../domain/digest.ts';

/** Needs a bucket with versioning and object lock. */
export class S3DigestStore implements DigestStore {
  readonly #s3: S3Client;
  readonly #bucket: string;
  readonly #retentionDays: number;
  constructor(s3: S3Client, bucket: string, retentionDays: number) { this.#s3 = s3; this.#bucket = bucket; this.#retentionDays = retentionDays; }

  async put(digest: Digest): Promise<void> {
    await this.#s3.send(new PutObjectCommand({
      Bucket: this.#bucket, Key: `${digest.day}.json`, Body: JSON.stringify(digest), ContentType: 'application/json', IfNoneMatch: '*',
      ObjectLockMode: 'COMPLIANCE', ObjectLockRetainUntilDate: new Date(Date.now() + this.#retentionDays * 86_400_000),
    }));
  }

  async read(): Promise<{ digests: Digest[]; problems: string[] }> {
    // Object lock protects versions, not names. A newer version or delete marker can hide the original, so look for both.
    const problems: string[] = [], originals = new Map<string, string>();
    let key: string | undefined, version: string | undefined;
    do {
      const page = await this.#s3.send(new ListObjectVersionsCommand({ Bucket: this.#bucket, KeyMarker: key, VersionIdMarker: version }));
      for (const m of page.DeleteMarkers ?? []) problems.push(`${m.Key}: delete marker added`);
      for (const v of page.Versions ?? []) {
        if (originals.has(v.Key!)) problems.push(`${v.Key}: written more than once`);
        // Versions are listed newest first, so the last one seen is the original.
        originals.set(v.Key!, v.VersionId!);
      }
      key = page.IsTruncated ? page.NextKeyMarker : undefined;
      version = page.IsTruncated ? page.NextVersionIdMarker : undefined;
    } while (key);
    const digests = await Promise.all([...originals].sort(([a], [b]) => (a < b ? -1 : 1)).map(async ([k, v]) => {
      const object = await this.#s3.send(new GetObjectCommand({ Bucket: this.#bucket, Key: k, VersionId: v }));
      return JSON.parse(await object.Body!.transformToString()) as Digest;
    }));
    return { digests, problems };
  }
}
