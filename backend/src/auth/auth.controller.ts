import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CurrentUser,
  Public,
  RefreshTokenError,
  type TokenPair,
} from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { APP_ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { AuthUser } from '../users/users.repository.js';
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  type ChangePasswordInput,
  type LoginInput,
  type RegisterInput,
} from './auth.schemas.js';
import { CredentialsService } from './credentials.service.js';
import {
  assertFetchRequest,
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from './refresh-cookie.js';

export interface AuthSessionResponse {
  accessToken: string;
  expiresIn: number;
  user: { id: string; email: string; createdAt: Date };
}

const throttleLimit =
  (key: 'THROTTLE_LOGIN_LIMIT' | 'THROTTLE_REGISTER_LIMIT') => () =>
    Number(process.env[key] ?? (key === 'THROTTLE_LOGIN_LIMIT' ? 5 : 3));

@Controller()
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  @Public()
  @Post('auth/register')
  @Throttle({
    default: { limit: throttleLimit('THROTTLE_REGISTER_LIMIT'), ttl: 60_000 },
  })
  async register(
    @Body({ schema: registerSchema }) body: RegisterInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const { user, tokens } = await this.credentials.register(
      body.email,
      body.password,
    );
    return this.session(res, user, tokens);
  }

  @Public()
  @Post('auth/login')
  @HttpCode(200)
  @Throttle({
    default: { limit: throttleLimit('THROTTLE_LOGIN_LIMIT'), ttl: 60_000 },
  })
  async login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const { user, tokens } = await this.credentials.login(
      body.email,
      body.password,
    );
    return this.session(res, user, tokens);
  }

  @Public()
  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    assertFetchRequest(req);
    const token = readRefreshCookie(req);
    if (!token) throw new UnauthorizedException('Not signed in');
    try {
      const tokens = await this.credentials.refresh(token);
      const user = await this.credentials.userFromAccessToken(
        tokens.accessToken,
      );
      return this.session(res, user, tokens);
    } catch (error) {
      if (error instanceof RefreshTokenError) {
        clearRefreshCookie(res, this.env.COOKIE_SECURE);
        throw new UnauthorizedException(
          'Session expired, please sign in again',
        );
      }
      throw error;
    }
  }

  @Public()
  @Post('auth/logout')
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    assertFetchRequest(req);
    await this.credentials.logout(readRefreshCookie(req));
    clearRefreshCookie(res, this.env.COOKIE_SECURE);
  }

  @Post('auth/logout-all')
  @HttpCode(204)
  async logoutAll(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.credentials.logoutEverywhere(user.id);
    clearRefreshCookie(res, this.env.COOKIE_SECURE);
  }

  @Patch('auth/password')
  @Throttle({
    default: { limit: throttleLimit('THROTTLE_LOGIN_LIMIT'), ttl: 60_000 },
  })
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body({ schema: changePasswordSchema }) body: ChangePasswordInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const result = await this.credentials.changePassword(
      user,
      body.currentPassword,
      body.newPassword,
    );
    return this.session(res, result.user, result.tokens);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): AuthSessionResponse['user'] {
    return { id: user.id, email: user.email, createdAt: user.createdAt };
  }

  private session(
    res: Response,
    user: AuthUser,
    tokens: TokenPair,
  ): AuthSessionResponse {
    setRefreshCookie(res, tokens.refreshToken, {
      secure: this.env.COOKIE_SECURE,
      maxAgeMs: this.env.REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    });
    return {
      accessToken: tokens.accessToken,
      expiresIn: tokens.expiresIn,
      user: { id: user.id, email: user.email, createdAt: user.createdAt },
    };
  }
}
