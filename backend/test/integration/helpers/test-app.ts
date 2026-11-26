import 'reflect-metadata';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { inject } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { APP_ENV } from '../../../src/config/config.module.js';
import type { Env } from '../../../src/config/env.js';
import { configureApp } from '../../../src/main.js';

export interface TestApp {
  app: NestExpressApplication;
  http: () => ReturnType<typeof request>;
  dataSource: DataSource;
  close: () => Promise<void>;
}

/** Boots the real AppModule against the testcontainer database, with the production HTTP pipeline. */
export async function createTestApp(
  overrides: Record<string, string> = {},
): Promise<TestApp> {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: inject('databaseUrl'),
    JWT_ACCESS_SECRET: 'test-secret-that-is-at-least-32-bytes-long!!',
    COOKIE_SECURE: 'false',
    AI_FAKE: 'true',
    THROTTLE_DEFAULT_LIMIT: '10000',
    THROTTLE_LOGIN_LIMIT: '1000',
    THROTTLE_REGISTER_LIMIT: '1000',
    THROTTLE_ASSISTANT_LIMIT: '1000',
    ...overrides,
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  configureApp(app, app.get<Env>(APP_ENV));
  await app.init();
  return {
    app,
    http: () => request(app.getHttpServer()),
    dataSource: app.get(DataSource),
    close: () => app.close(),
  };
}

let counter = 0;
export function uniqueEmail(prefix = 'user'): string {
  counter += 1;
  return `${prefix}.${Date.now()}.${counter}@example.com`;
}

export const STRONG_PASSWORD = 'correct-horse-battery';

/** Extracts the `rt` refresh cookie value from a Set-Cookie header. */
export function refreshCookie(res: {
  headers: Record<string, unknown>;
}): string | undefined {
  const raw = res.headers['set-cookie'];
  const cookies = Array.isArray(raw)
    ? (raw as string[])
    : typeof raw === 'string'
      ? [raw]
      : [];
  const match = cookies.find((c) => c.startsWith('rt='));
  return match?.split(';')[0];
}

export async function registerUser(t: TestApp, email = uniqueEmail()) {
  const res = await t
    .http()
    .post('/api/v1/auth/register')
    .send({ email, password: STRONG_PASSWORD })
    .expect(201);
  return {
    email,
    accessToken: res.body.accessToken as string,
    cookie: refreshCookie(res)!,
    userId: res.body.user.id as string,
  };
}
