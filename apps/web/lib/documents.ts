import { apiRequest } from './api';

const mediaTypes: Record<string, string> = {
  pdf: 'application/pdf',
  xml: 'application/xml',
  csv: 'text/csv',
  txt: 'text/plain',
  afd: 'text/plain',
  aej: 'text/plain',
  json: 'application/json',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  zip: 'application/zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg'
};

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result ?? '');
      resolve(value.slice(value.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('Falha ao ler arquivo.'));
    reader.readAsDataURL(file);
  });
}

/** Checks the file and prepares its content to be sent. */
export async function readUpload(file: File) {
  if (!file.size || file.size > 10 * 1024 * 1024) {
    throw new Error('O arquivo deve ter conteúdo e no máximo 10 MB.');
  }
  const mediaType = /\.xml$/i.test(file.name) ? "application/xml" : file.type || mediaTypes[file.name.split('.').pop()?.toLowerCase() ?? ''];
  if (!mediaType) throw new Error('Tipo de arquivo desconhecido.');
  return {fileName: file.name, mediaType, base64: await fileToBase64(file)};
}

export async function uploadDocument(file: File, token: string, tenantId: string, departmentCode: string) {
  return apiRequest<{ id: string; sha256?:string }>('/tenants/current/documents', token, {
    tenantId,
    method: 'POST',
    body: {
      ...await readUpload(file),
      classification: 'confidential',
      departmentCode
    }
  });
}
