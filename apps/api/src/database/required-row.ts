import { InternalServerErrorException } from '@nestjs/common';

/** Read a required row after domain checks, RETURNING, or a scalar aggregate.
 * Optional reads must continue to handle an empty result explicitly. */
export function requiredRow<T>(result: { rows: T[] }): T {
  const row = result.rows[0];
  if (row === undefined) {
    throw new InternalServerErrorException('Expected a database row but the query returned none.');
  }
  return row;
}
