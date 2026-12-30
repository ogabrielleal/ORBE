import { Injectable, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { createConnection } from 'node:net';
import { env } from '../../config/env.js';
import { encodeClamAvChunk, encodeClamAvEnd, parseClamAvResponse } from './clamav-protocol.js';

@Injectable()
export class ClamAvScannerService {
  async assertClean(bytes: Buffer): Promise<void> {
    if (env.ORBE_ANTIVIRUS_MODE === 'disabled') return;
    const host = env.ORBE_CLAMAV_HOST;
    const port = env.ORBE_CLAMAV_PORT;
    const timeoutMs = env.ORBE_CLAMAV_TIMEOUT_MS;
    const maxBytes = env.ORBE_CLAMAV_MAX_BYTES;
    if (bytes.length > maxBytes) throw new UnprocessableEntityException('Arquivo excede o limite configurado para análise antivírus.');

    const response = await new Promise<string>((resolve, reject) => {
      const socket = createConnection({ host, port });
      const chunks: Buffer[] = [];
      let settled = false;
      const finish = (error?: Error, value?: string) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (error) reject(error); else resolve(value ?? '');
      };
      socket.setTimeout(timeoutMs, () => finish(new Error('ClamAV scan timed out.')));
      socket.on('error', (error) => finish(error));
      // A normal close emits no 'error' and clears the timeout: without this the upload would wait forever.
      socket.on('close', () => finish(new Error('ClamAV closed the connection without a complete response.')));
      socket.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        const current = Buffer.concat(chunks);
        const terminator = current.indexOf(0);
        if (terminator >= 0) finish(undefined, current.subarray(0, terminator).toString('utf8'));
        else if (current.length > 1024) finish(new Error('ClamAV response exceeded the protocol limit.'));
      });
      socket.on('connect', () => {
        socket.write(Buffer.from('zINSTREAM\0', 'ascii'));
        const frameSize = 64 * 1024;
        for (let offset = 0; offset < bytes.length; offset += frameSize) {
          socket.write(encodeClamAvChunk(bytes.subarray(offset, Math.min(offset + frameSize, bytes.length))));
        }
        socket.end(encodeClamAvEnd());
      });
    }).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Unknown ClamAV failure';
      throw new ServiceUnavailableException(`Antivírus indisponível; upload bloqueado por segurança. ${message}`);
    });

    let result: ReturnType<typeof parseClamAvResponse>;
    try { result = parseClamAvResponse(response); }
    catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid ClamAV response';
      throw new ServiceUnavailableException(`Não foi possível validar a resposta do antivírus; upload bloqueado. ${message}`);
    }
    if (!result.clean) throw new UnprocessableEntityException(`Arquivo infectado: ${result.signature ?? 'ameaça detectada'}. Upload bloqueado.`);
  }
}
