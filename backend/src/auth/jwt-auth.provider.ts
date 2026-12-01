import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import { UsersRepository, type AuthUser } from '../users/users.repository.js';

/** Verifies `Authorization: Bearer` access tokens and loads the current user on every request. */
@Injectable()
export class JwtAuth extends JwtBearerProvider<AuthUser> {
  constructor(
    private readonly users: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this, { order: 1 });
  }

  protected async validate({ sub, iat }: JwtClaims): Promise<AuthUser | null> {
    if (!sub) return null;
    const user = await this.users.findById(sub);
    if (!user) return null;
    // Tokens issued in an earlier second than the last password change are no longer valid (iat is in seconds).
    if (
      typeof iat === 'number' &&
      iat < Math.floor(user.passwordChangedAt.getTime() / 1000)
    )
      return null;
    return user;
  }
}
