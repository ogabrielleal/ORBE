export interface DocumentStoragePort {
  readonly driver: 'local' | 's3';
  put(tenantId: string, extension: string, bytes: Buffer): Promise<string>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}
