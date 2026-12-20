import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';

@Injectable()
export class ExpansionCryptoService {
  private masterKey(): Buffer {
    const raw = process.env.ORBE_PII_ENCRYPTION_KEY;
    if (!raw) throw new Error('ORBE_PII_ENCRYPTION_KEY is required before storing taxpayer personal data.');
    const key = Buffer.from(raw, 'base64');
    if (key.length !== 32) throw new Error('ORBE_PII_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
    return key;
  }

  private encryptionKey(): Buffer {
    return createHmac('sha256', this.masterKey()).update('orbe-pii-encryption-v1').digest();
  }

  private indexKey(): Buffer {
    return createHmac('sha256', this.masterKey()).update('orbe-pii-blind-index-v1').digest();
  }

  encrypt(value: string): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    // Format: version byte | 96-bit IV | 128-bit GCM tag | ciphertext.
    return Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), encrypted]);
  }

  blindIndexCpf(value: string): string {
    const cpf = value.replace(/\D/g, '');
    if (!isValidCpf(cpf)) throw new Error('A valid 11-digit CPF is required.');
    return createHmac('sha256', this.indexKey()).update(`irpf-cpf:${cpf}`).digest('hex');
  }
}

function isValidCpf(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const digits = cpf.split('').map(Number);
  for (let position = 9; position < 11; position += 1) {
    let sum = 0;
    for (let i = 0; i < position; i += 1) sum += digits[i]! * ((position + 1) - i);
    const remainder = (sum * 10) % 11;
    const check = remainder === 10 ? 0 : remainder;
    if (digits[position] !== check) return false;
  }
  return true;
}
