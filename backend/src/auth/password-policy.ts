import { z } from 'zod';

/** A short denylist of the most common passwords that satisfy the length rule. */
const COMMON_PASSWORDS = new Set([
  '1234567890',
  '12345678910',
  '0123456789',
  'qwertyuiop',
  'password123',
  'password1234',
  'passw0rd123',
  'iloveyou123',
  'qwerty12345',
  'qwerty123456',
  '1q2w3e4r5t',
  '1qaz2wsx3edc',
  'abc1234567',
  'aaaaaaaaaa',
  'letmein123',
  'welcome123',
  'admin12345',
  'football123',
  'monkey12345',
  'dragon12345',
]);

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Strength rules apply when a password is set (sign-up, change), never at sign-in. */
export const newPasswordSchema = z
  .string()
  .min(
    PASSWORD_MIN_LENGTH,
    `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
  )
  .max(PASSWORD_MAX_LENGTH)
  .refine(
    (value) => !COMMON_PASSWORDS.has(value.toLowerCase()),
    'Password is too common',
  );
