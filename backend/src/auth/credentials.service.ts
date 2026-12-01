import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  PasswordHasher,
  TokenService,
  type TokenPair,
} from '@nestjs/authentication';
import {
  EmailTakenError,
  UsersRepository,
  type AuthUser,
} from '../users/users.repository.js';

export interface SignedIn {
  user: AuthUser;
  tokens: TokenPair;
}

@Injectable()
export class CredentialsService {
  constructor(
    private readonly users: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly tokens: TokenService,
  ) {}

  async register(email: string, password: string): Promise<SignedIn> {
    try {
      const user = await this.users.create(
        email,
        await this.passwordHasher.hash(password),
      );
      return {
        user,
        tokens: await this.tokens.issue(user.id, { method: 'password' }),
      };
    } catch (error) {
      if (error instanceof EmailTakenError)
        throw new ConflictException('Email is already registered');
      throw error;
    }
  }

  async login(email: string, password: string): Promise<SignedIn> {
    const found = await this.users.findCredentialsByEmail(email);
    // Always verify (a dummy hash when the user is unknown) so timing does not reveal registered emails.
    const valid = await this.passwordHasher.verify(
      password,
      found?.passwordHash,
    );
    if (!valid || !found)
      throw new UnauthorizedException('Invalid email or password');
    if (this.passwordHasher.needsRehash(found.passwordHash)) {
      await this.users.updatePasswordHash(
        found.user.id,
        await this.passwordHasher.hash(password),
      );
    }
    return {
      user: found.user,
      tokens: await this.tokens.issue(found.user.id, { method: 'password' }),
    };
  }

  refresh(refreshToken: string): Promise<TokenPair> {
    return this.tokens.refresh(refreshToken);
  }

  /** The user a token we just minted belongs to (its `sub`); no signature check needed on our own fresh token. */
  async userFromAccessToken(accessToken: string): Promise<AuthUser> {
    const payload = accessToken.split('.')[1] ?? '';
    const { sub } = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { sub?: string };
    const user = sub ? await this.users.findById(sub) : null;
    if (!user)
      throw new UnauthorizedException('Session expired, please sign in again');
    return user;
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (refreshToken) await this.tokens.revoke(refreshToken);
  }

  logoutEverywhere(userId: string): Promise<void> {
    return this.tokens.revokeAll(userId);
  }

  /** Changes the password, signs out every other client, and returns a fresh session for this one. */
  async changePassword(
    user: AuthUser,
    currentPassword: string,
    newPassword: string,
  ): Promise<SignedIn> {
    const hash = await this.users.findPasswordHash(user.id);
    if (
      !(await this.passwordHasher.verify(currentPassword, hash ?? undefined))
    ) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    // Second precision: access tokens carry `iat` in seconds; older ones are rejected by JwtAuth.
    const changedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
    await this.users.updatePasswordHash(
      user.id,
      await this.passwordHasher.hash(newPassword),
      changedAt,
    );
    await this.tokens.revokeAll(user.id);
    const updated = (await this.users.findById(user.id)) ?? user;
    return {
      user: updated,
      tokens: await this.tokens.issue(user.id, { method: 'password' }),
    };
  }
}
