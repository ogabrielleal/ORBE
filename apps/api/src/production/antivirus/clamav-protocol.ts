/** Encode one ClamAV INSTREAM frame: 4-byte network-order length + payload. */
export function encodeClamAvChunk(bytes: Buffer): Buffer {
  if (!Buffer.isBuffer(bytes)) throw new TypeError('ClamAV chunk must be a Buffer.');
  if (bytes.length > 0xffffffff) throw new RangeError('ClamAV chunk exceeds protocol limit.');
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32BE(bytes.length, 0);
  return Buffer.concat([header, bytes]);
}

/** ClamAV terminates INSTREAM with a four-byte zero-length frame. */
export function encodeClamAvEnd(): Buffer {
  return Buffer.alloc(4);
}

export function parseClamAvResponse(response: string): { clean: boolean; signature?: string } {
  const normalized = response.trim();
  if (/^stream:\s*OK$/i.test(normalized)) return { clean: true };
  const found = normalized.match(/^stream:\s*(.+)\s+FOUND$/i);
  if (found) return { clean: false, signature: found[1] };
  throw new Error(`Unexpected ClamAV response: ${normalized.slice(0, 240) || '(empty)'}`);
}
