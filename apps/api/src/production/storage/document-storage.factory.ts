import { LocalDocumentStorage } from './local-document.storage.js';
import { S3DocumentStorage } from './s3-document.storage.js';
export const DOCUMENT_STORAGE = Symbol('DOCUMENT_STORAGE');
export const documentStorageProvider = {
  provide: DOCUMENT_STORAGE,
  useFactory: () => process.env.ORBE_DOCUMENT_STORAGE_DRIVER === 's3' ? new S3DocumentStorage() : new LocalDocumentStorage()
};
