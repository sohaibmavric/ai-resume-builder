import { ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';

export const REFRESH_COOKIE = 'rt';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export interface RefreshCookieOptions {
  secure: boolean;
  maxAgeMs: number;
}

export function setRefreshCookie(
  res: Response,
  token: string,
  options: RefreshCookieOptions,
): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: options.secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    maxAge: options.maxAgeMs,
  });
}

export function clearRefreshCookie(res: Response, secure: boolean): void {
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  });
}

export function readRefreshCookie(req: Request): string | undefined {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[
    REFRESH_COOKIE
  ];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Defense in depth for cookie-authenticated endpoints: a cross-site form cannot set this header. */
export function assertFetchRequest(req: Request): void {
  if (req.get('x-requested-with') !== 'fetch') {
    throw new ForbiddenException('Missing X-Requested-With: fetch header');
  }
}
