import 'reflect-metadata';
import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { DatabaseExceptionFilter } from './common/filters/database-exception.filter.js';
import { requestTimer } from './monitoring/request-timer.js';
import { corsOrigins, env } from './config/env.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, bodyParser: false });
  app.disable('x-powered-by');
  app.use(requestTimer);
  app.use((_request: unknown, response: import('node:http').ServerResponse, next: () => void) => {
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  app.useBodyParser('json', { limit: '15mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '15mb' });
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: corsOrigins,
    credentials: false,
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Tenant-Id', 'Idempotency-Key'],
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['Content-Disposition', 'Content-Type']
  });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true }
  }));
  app.useGlobalFilters(new DatabaseExceptionFilter());
  app.enableShutdownHooks();
  await app.listen(env.API_PORT, '0.0.0.0');
  console.log(`ORBE API listening on http://localhost:${env.API_PORT}/api/v1`);
}

bootstrap().catch((error: unknown) => {
  console.error('ORBE API failed to start', error);
  process.exit(1);
});
