import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { env } from './config/env.js';

if (!['worker','all'].includes(env.ORBE_PROCESS_ROLE)) {
  throw new Error('Set ORBE_PROCESS_ROLE=worker (or all) before starting the ORBE worker process.');
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error','warn','log'] });
console.log(`[ORBE worker] started with role=${env.ORBE_PROCESS_ROLE}`);
const shutdown = async (signal: string) => {
  console.log(`[ORBE worker] received ${signal}; shutting down.`);
  await app.close();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
