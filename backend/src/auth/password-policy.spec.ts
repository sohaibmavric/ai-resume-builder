import { newPasswordSchema } from './password-policy.js';

describe('newPasswordSchema', () => {
  it('accepts a long, uncommon passphrase', () => {
    expect(newPasswordSchema.safeParse('correct-horse-battery').success).toBe(
      true,
    );
  });

  it('rejects passwords shorter than 10 characters', () => {
    expect(newPasswordSchema.safeParse('short1234').success).toBe(false);
  });

  it('rejects common passwords regardless of case', () => {
    expect(newPasswordSchema.safeParse('Password123').success).toBe(false);
  });

  it('rejects passwords over 128 characters', () => {
    expect(newPasswordSchema.safeParse('a'.repeat(129)).success).toBe(false);
  });
});
