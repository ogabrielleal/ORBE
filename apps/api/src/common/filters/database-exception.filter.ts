import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';

const byDatabaseCode: Record<string, { status: number; message: string }> = {
  '23505': { status: HttpStatus.CONFLICT, message: 'Registro duplicado. Verifique os dados informados.' },
  '23503': { status: HttpStatus.BAD_REQUEST, message: 'Relacionamento inválido. Verifique se o registro relacionado pertence ao escritório ativo.' },
  '23514': { status: HttpStatus.BAD_REQUEST, message: 'Um dos campos não atende às regras de validação.' },
  '22P02': { status: HttpStatus.BAD_REQUEST, message: 'Formato de identificador ou valor inválido.' },
  '22007': { status: HttpStatus.BAD_REQUEST, message: 'Data inválida.' },
  '22008': { status: HttpStatus.BAD_REQUEST, message: 'Data inválida.' },
  '42501': { status: HttpStatus.FORBIDDEN, message: 'Operação não autorizada.' },
  'P0002': { status: HttpStatus.NOT_FOUND, message: 'Registro não encontrado ou indisponível.' }
};

/** Status of the errors raised while the request body is read, such as a file above the limit. */
function requestStatus(exception: unknown): number | undefined {
  const status = (exception as { statusCode?: unknown; expose?: unknown } | null)?.expose === true ? (exception as { statusCode?: unknown }).statusCode : undefined;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

/** Class, code and stack only: the message and the detail of a database error may carry personal data. */
export function traceOf(exception: unknown) {
  if (!(exception instanceof Error)) return { type: typeof exception };
  const frames = (exception.stack ?? '').split('\n').filter(line => /^\s+at /.test(line)).slice(0, 12).map(line => line.trim());
  return { type: exception.name, code: (exception as { code?: unknown }).code, frames };
}

@Catch()
export class DatabaseExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    const code = (exception as { code?: unknown } | null)?.code;
    const mapped = typeof code === 'string' ? byDatabaseCode[code] : undefined;
    if (mapped) {
      response.status(mapped.status).json({ statusCode: mapped.status, message: mapped.message });
      return;
    }
    const status = requestStatus(exception);
    if (status) {
      response.status(status).json({ statusCode: status, message: status === 413 ? 'O conteúdo enviado excede o limite de tamanho.' : 'Não foi possível ler os dados enviados.' });
      return;
    }
    const supportId = randomUUID();
    console.error('[ORBE API] Unexpected error', supportId, JSON.stringify(traceOf(exception)));
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR, supportId, message: `Erro interno. Informe o código ${supportId} ao suporte.`
    });
  }
}
