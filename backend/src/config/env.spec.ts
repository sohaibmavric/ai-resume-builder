import { loadEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5434/db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('loadEnv', () => {
  it('applies defaults', () => {
    const env = loadEnv(base);
    expect(env.PORT).toBe(4000);
    expect(env.JWT_ACCESS_TTL_SECONDS).toBe(900);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.AI_DAILY_QUOTA).toBe(50);
  });

  it('rejects a short JWT secret without echoing its value', () => {
    expect(() => loadEnv({ ...base, JWT_ACCESS_SECRET: 'tooshort' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
    expect(() =>
      loadEnv({ ...base, JWT_ACCESS_SECRET: 'tooshort' }),
    ).not.toThrow(/tooshort/);
  });

  it('parses booleans from strings', () => {
    expect(
      loadEnv({ ...base, COOKIE_SECURE: 'true', AI_FAKE: 'true' }),
    ).toMatchObject({ COOKIE_SECURE: true, AI_FAKE: true });
  });
});
