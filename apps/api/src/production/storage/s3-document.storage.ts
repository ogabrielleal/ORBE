import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import { DocumentStoragePort } from './document-storage.port.js';

@Injectable()
export class S3DocumentStorage implements DocumentStoragePort {
  readonly driver = 's3' as const;
  private readonly bucket = process.env.ORBE_S3_BUCKET ?? '';
  private readonly client = new S3Client({
    region: process.env.ORBE_S3_REGION ?? 'us-east-1',
    endpoint: process.env.ORBE_S3_ENDPOINT || undefined,
    forcePathStyle: process.env.ORBE_S3_FORCE_PATH_STYLE === 'true',
    credentials: process.env.ORBE_S3_ACCESS_KEY && process.env.ORBE_S3_SECRET_KEY
      ? { accessKeyId: process.env.ORBE_S3_ACCESS_KEY, secretAccessKey: process.env.ORBE_S3_SECRET_KEY }
      : undefined
  });
  private assertReady() { if (!this.bucket) throw new InternalServerErrorException('ORBE S3 storage is not configured.'); }
  private safeKey(key: string) {
    if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]{1,8}$/i.test(key)) throw new InternalServerErrorException('Invalid document storage key.');
    return key;
  }
  async put(tenantId: string, extension: string, bytes: Buffer): Promise<string> {
    this.assertReady();
    if (!/^[0-9a-f-]{36}$/i.test(tenantId) || !/^[a-z0-9]{1,8}$/i.test(extension)) throw new InternalServerErrorException('Invalid storage metadata.');
    const key = `${tenantId}/${randomUUID()}.${extension}`;
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentLength: bytes.length, ServerSideEncryption: 'AES256' }));
    return key;
  }
  async get(key: string): Promise<Buffer> {
    this.assertReady();
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.safeKey(key) }));
    if (!result.Body) throw new InternalServerErrorException('Stored document has no body.');
    return Buffer.from(await result.Body.transformToByteArray());
  }
  async delete(key: string): Promise<void> {
    this.assertReady();
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.safeKey(key) }));
  }
}
