import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import ts from 'typescript';
import dotenv from 'dotenv';

dotenv.config({ path: process.env.ORBE_ENV_FILE ?? resolve('../../.env'), quiet: true });
if (!process.env.DATABASE_URL) throw new Error('Configure DATABASE_URL for the migrated development database.');
const client = new pg.Client({connectionString: process.env.DATABASE_URL});

// PREPARE parses and resolves SQL without running application statements.
// Only static SQL passed directly to query() is covered.
function staticQueries(file) {
  const src = ts.createSourceFile(file, readFileSync(file,'utf8'), ts.ScriptTarget.Latest);
  const queries = [];
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'query') {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg) && /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\s/i.test(arg.text)) {
        queries.push({ sql: arg.text, line: src.getLineAndCharacterOfPosition(arg.getStart(src)).line + 1 });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(src);
  return queries;
}

let total = 0;
let failed = 0;
await client.connect();
try {
  await client.query('BEGIN READ ONLY');
  for (const file of globSync('src/**/*.ts')) {
    for (const { sql, line } of staticQueries(file)) {
      total++;
      await client.query('SAVEPOINT check_query');
      try {
        await client.query({ text: 'PREPARE orbe_check AS ' + sql, queryMode: 'extended' });
        await client.query('DEALLOCATE orbe_check');
      } catch (error) {
        failed++;
        console.error(file + ':' + line, error.code, error.message, error.position);
        await client.query('ROLLBACK TO SAVEPOINT check_query');
      }
      await client.query('RELEASE SAVEPOINT check_query');
    }
  }
} finally {
  await client.query('ROLLBACK');
  await client.end();
}
console.log('Static application SQL checked:', total, 'failures:', failed);
if (failed || !total) process.exitCode = 1;
