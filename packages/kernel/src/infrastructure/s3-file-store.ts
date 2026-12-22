import { GetObjectCommand, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import type { FileStore } from '../application/evidence-files.ts';

/** Needs a bucket with versioning. How long files are locked is set on the bucket, because retention is open (OD-6). */
export class S3FileStore implements FileStore {
  readonly #s3: S3Client;
  readonly #bucket: string;
  constructor(s3: S3Client, bucket: string) { this.#s3 = s3; this.#bucket = bucket; }
  async put(key: string, bytes: Uint8Array): Promise<void> {
    await this.#s3.send(new PutObjectCommand({ Bucket: this.#bucket, Key: key, Body: bytes, ContentType: 'application/octet-stream', IfNoneMatch: '*' }));
  }
  async get(key: string): Promise<Uint8Array> {
    return (await this.#s3.send(new GetObjectCommand({ Bucket: this.#bucket, Key: key }))).Body!.transformToByteArray();
  }
}
