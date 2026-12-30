import { BadRequestException, HttpException } from '@nestjs/common';

/** Runs a validation of the calculation engines. They throw plain errors, which describe a mistake in the data sent and not a failure of the system. */
export function domain<T>(run: () => T): T {
  try { return run(); }
  catch (error) {
    if (error instanceof HttpException) throw error;
    // The text of a TypeError describes the code, not the data.
    const readable = error instanceof Error && !(error instanceof TypeError);
    throw new BadRequestException(readable ? error.message : 'Dados incompletos ou em formato inválido.');
  }
}
