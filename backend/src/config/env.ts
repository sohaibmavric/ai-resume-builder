import { z } from 'zod';

const booleanFromString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECURE: booleanFromString,
  CORS_ORIGIN: z.string().default('http://localhost:3100'),
  /** Number of reverse proxies in front of the API (0 = trust none). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  THROTTLE_DEFAULT_LIMIT: z.coerce.number().int().positive().default(120),
  THROTTLE_LOGIN_LIMIT: z.coerce.number().int().positive().default(5),
  THROTTLE_REGISTER_LIMIT: z.coerce.number().int().positive().default(3),
  THROTTLE_ASSISTANT_LIMIT: z.coerce.number().int().positive().default(20),
  OPENAI_API_KEY: z.string().optional(),
  AI_FAKE: booleanFromString,
  AI_DAILY_QUOTA: z.coerce.number().int().positive().default(50),
  AI_MODEL_DEFAULT: z.string().default('gpt-4.1'),
  AI_MODEL_FAST: z.string().default('gpt-4.1-mini'),
  /** Off by default: traces would send resume PII to the provider's tracing dashboard. */
  AI_TRACING: booleanFromString,
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  JOB_CONCURRENCY: z.coerce.number().int().positive().default(4),
  JOB_TIMEOUT_MS: z.coerce.number().int().positive().default(180_000),
  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  STORAGE_DIR: z.string().default('./storage'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}
