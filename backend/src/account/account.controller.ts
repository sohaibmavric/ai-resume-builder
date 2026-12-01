import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Res,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { clearRefreshCookie } from '../auth/refresh-cookie.js';
import { APP_ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { AuthUser } from '../users/users.repository.js';
import { AccountService, type AccountExport } from './account.service.js';

const deleteAccountSchema = z.strictObject({
  password: z.string().min(1).max(128),
});

@Controller('me')
export class AccountController {
  constructor(
    private readonly account: AccountService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  @Get('export')
  @Header('Cache-Control', 'no-store')
  async export(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccountExport> {
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="resumeforge-export-${date}.json"`,
    );
    return this.account.export(user);
  }

  @Delete()
  @HttpCode(204)
  // Password-confirmed: throttle like sign-in to stop password guessing with a stolen access token.
  @Throttle({ default: { limit: () => Number(process.env.THROTTLE_LOGIN_LIMIT ?? 5), ttl: 60_000 } })
  async delete(
    @CurrentUser() user: AuthUser,
    @Body({ schema: deleteAccountSchema })
    body: z.infer<typeof deleteAccountSchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.account.delete(user, body.password);
    clearRefreshCookie(res, this.env.COOKIE_SECURE);
  }
}
