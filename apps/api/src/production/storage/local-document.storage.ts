import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

@Injectable()
export class LocalDocumentStorage {
  readonly driver = 'local' as const;
  private readonly root = resolve(process.env.ORBE_DOCUMENT_STORAGE_PATH ?? '../../var/documents');

  async put(tenantId: string, extension: string, bytes: Buffer): Promise<string> {
    const key = `${tenantId}/${randomUUID()}.${extension}`;
    const target = resolve(this.root, key);
    const rel=relative(this.root,target);
    if (isAbsolute(rel) || rel==='..' || rel.startsWith(`..${process.platform==='win32'?'\\':'/'}`)) throw new InternalServerErrorException('Invalid storage key.');
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
    return key;
  }

  async delete(key:string):Promise<void> {
    const target=resolve(this.root,key);
    const rel=relative(this.root,target);
    if(isAbsolute(rel)||rel==='..'||rel.startsWith(`..${process.platform==='win32'?'\\':'/'}`)) throw new InternalServerErrorException('Invalid storage key.');
    await unlink(target).catch(()=>undefined);
  }

  async get(key: string): Promise<Buffer> {
    const target = resolve(this.root, key);
    const rel=relative(this.root,target);
    if (isAbsolute(rel) || rel==='..' || rel.startsWith(`..${process.platform==='win32'?'\\':'/'}`)) throw new InternalServerErrorException('Invalid storage key.');
    return readFile(target);
  }
}
