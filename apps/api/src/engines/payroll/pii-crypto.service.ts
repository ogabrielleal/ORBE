import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';

@Injectable()
export class PayrollPiiCryptoService {
  private key():Buffer {
    const raw=process.env.ORBE_PII_ENCRYPTION_KEY;
    if(!raw)throw new Error('ORBE_PII_ENCRYPTION_KEY is required before storing employee personal data.');
    const key=Buffer.from(raw,'base64');if(key.length!==32)throw new Error('ORBE_PII_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');return key;
  }
  encrypt(value:string):Buffer {
    const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',this.key(),iv);const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);
  }
  decrypt(value:Buffer):string {
    const decipher=createDecipheriv('aes-256-gcm',this.key(),value.subarray(0,12));decipher.setAuthTag(value.subarray(12,28));
    return Buffer.concat([decipher.update(value.subarray(28)),decipher.final()]).toString('utf8');
  }
  fingerprint(value:string):string { return createHmac('sha256',this.key()).update(`payload:${value}`).digest('hex'); }
  blindIndex(value:string):string {
    const normalized=value.replace(/\D/g,'');if(normalized.length!==11)throw new Error('CPF must contain 11 digits.');return createHmac('sha256',this.key()).update(`cpf:${normalized}`).digest('hex');
  }
}
