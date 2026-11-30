import fs from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export type StorageBackend = 'local' | 's3';

function isS3Configured(): boolean {
  return Boolean(
    process.env.S3_BUCKET?.trim() &&
      process.env.S3_ACCESS_KEY?.trim() &&
      process.env.S3_SECRET_KEY?.trim()
  );
}

function getS3Client(): S3Client {
  const endpoint = process.env.S3_ENDPOINT?.trim() || undefined;
  return new S3Client({
    region: process.env.S3_REGION?.trim() || 'us-east-1',
    endpoint,
    forcePathStyle: Boolean(endpoint),
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY!.trim(),
      secretAccessKey: process.env.S3_SECRET_KEY!.trim(),
    },
  });
}

export async function storeBufferToBackend(
  buf: Buffer,
  tenantId: string,
  fileId: string,
  ext: string,
  mimeType: string
): Promise<{ storageBackend: StorageBackend; diskPath: string }> {
  const safeTenant = tenantId.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `${fileId}.${ext}`;

  if (isS3Configured()) {
    const bucket = process.env.S3_BUCKET!.trim();
    const key = `uploads/${safeTenant}/${fileName}`;
    const client = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: buf,
        ContentType: mimeType,
      })
    );
    return {
      storageBackend: 's3',
      diskPath: `s3://${bucket}/${key}`,
    };
  }

  const relDir = path.join('.storage', 'uploads', safeTenant);
  const absDir = path.join(process.cwd(), relDir);
  await fs.mkdir(absDir, { recursive: true });
  const relFilePath = path.join(relDir, fileName).replace(/\\/g, '/');
  await fs.writeFile(path.join(absDir, fileName), buf);
  return {
    storageBackend: 'local',
    diskPath: relFilePath,
  };
}

export async function readStoredFileBytes(file: {
  disk_path: string;
  storage_backend?: string | null;
}): Promise<Buffer> {
  if (file.disk_path.startsWith('s3://')) {
    const withoutScheme = file.disk_path.slice('s3://'.length);
    const slashIdx = withoutScheme.indexOf('/');
    if (slashIdx <= 0) throw new Error('Malformed S3 object path.');
    const bucket = withoutScheme.slice(0, slashIdx);
    const key = withoutScheme.slice(slashIdx + 1);
    const client = getS3Client();
    const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!out.Body) throw new Error('Empty S3 object body.');
    const arr = await out.Body.transformToByteArray();
    return Buffer.from(arr);
  }

  const storageRoot = path.resolve(process.cwd(), '.storage', 'uploads');
  const absPath = path.resolve(/*turbopackIgnore: true*/ process.cwd(), file.disk_path);
  if (!absPath.startsWith(storageRoot)) {
    throw new Error('Invalid storage path.');
  }
  return fs.readFile(absPath);
}
