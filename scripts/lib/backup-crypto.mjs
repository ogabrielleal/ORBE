import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('ORBE-BACKUP-ENC1\n', 'utf8');
const HEADER_LENGTH = MAGIC.length + 12 + 16;

export function parseBackupKey(raw) {
  if (!raw) throw new Error('ORBE_BACKUP_ENCRYPTION_KEY is required.');
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32 || key.toString('base64') !== raw) throw new Error('ORBE_BACKUP_ENCRYPTION_KEY must be canonical base64 for exactly 32 bytes.');
  return key;
}

export async function sha256File(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function encryptBackupFile(inputPath, outputPath, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const cipherPath = `${outputPath}.cipher.tmp`;
  try {
    await pipeline(createReadStream(inputPath), cipher, createWriteStream(cipherPath, { mode: 0o600 }));
    const tag = cipher.getAuthTag();
    const output = createWriteStream(outputPath, { mode: 0o600 });
    output.write(Buffer.concat([MAGIC, iv, tag]));
    await pipeline(createReadStream(cipherPath), output);
  } finally {
    await rm(cipherPath, { force: true });
  }
}

export async function decryptBackupFile(inputPath, outputPath, key) {
  const handle = await open(inputPath, 'r');
  let header;
  try {
    header = Buffer.alloc(HEADER_LENGTH);
    const { bytesRead } = await handle.read(header, 0, HEADER_LENGTH, 0);
    if (bytesRead !== HEADER_LENGTH || !header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Invalid ORBE encrypted backup header.');
  } finally {
    await handle.close();
  }
  const ivStart = MAGIC.length;
  const iv = header.subarray(ivStart, ivStart + 12);
  const tag = header.subarray(ivStart + 12, ivStart + 28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  await pipeline(createReadStream(inputPath, { start: HEADER_LENGTH }), decipher, createWriteStream(outputPath, { mode: 0o600 }));
}

export const backupEnvelope = Object.freeze({ magic: MAGIC.toString('utf8'), headerLength: HEADER_LENGTH, algorithm: 'aes-256-gcm' });
