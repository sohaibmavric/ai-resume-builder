import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { createValidationPipe } from './common/http/validation.js';
import { APP_ENV } from './config/config.module.js';
import type { Env } from './config/env.js';

/** Shared by main() and the integration tests so both run the same HTTP pipeline. */
export function configureApp(app: NestExpressApplication, env: Env): void {
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(cookieParser());
  app.set('trust proxy', 1);
  // Content-Disposition must be exposed or the web app cannot read download filenames cross-origin.
  app.enableCors({ origin: env.CORS_ORIGIN.split(','), credentials: true, exposedHeaders: ['Content-Disposition'] });
  app.useGlobalPipes(createValidationPipe());
  app.enableShutdownHooks();
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: false,
  });
  const env = app.get<Env>(APP_ENV);
  configureApp(app, env);

  const swagger = new DocumentBuilder()
    .setTitle('AI Resume Builder API')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    'api/docs',
    app,
    SwaggerModule.createDocument(app, swagger),
  );

  await app.listen(env.PORT);
}

if (process.env.NODE_ENV !== 'test') {
  // Local development: load backend/.env when present (real environment variables win).
  try {
    process.loadEnvFile();
  } catch {
    // No env file: rely on the process environment (containers, CI).
  }
  await bootstrap();
}
