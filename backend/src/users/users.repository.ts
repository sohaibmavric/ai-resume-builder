import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, type Repository } from 'typeorm';
import { User } from './user.entity.js';

/** Public user shape: never carries the password hash. */
export interface AuthUser {
  id: string;
  email: string;
  passwordChangedAt: Date;
  createdAt: Date;
}

export class EmailTakenError extends Error {}

const PG_UNIQUE_VIOLATION = '23505';

@Injectable()
export class UsersRepository {
  constructor(
    @InjectRepository(User) private readonly repo: Repository<User>,
  ) {}

  async create(email: string, passwordHash: string): Promise<AuthUser> {
    try {
      const user = await this.repo.save(
        this.repo.create({
          email: email.toLowerCase(),
          passwordHash,
          passwordChangedAt: new Date(),
        }),
      );
      return toAuthUser(user);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === PG_UNIQUE_VIOLATION
      ) {
        throw new EmailTakenError();
      }
      throw error;
    }
  }

  async findById(id: string): Promise<AuthUser | null> {
    const user = await this.repo.findOneBy({ id });
    return user ? toAuthUser(user) : null;
  }

  async findCredentialsByEmail(
    email: string,
  ): Promise<{ user: AuthUser; passwordHash: string } | null> {
    const user = await this.repo.findOneBy({ email: email.toLowerCase() });
    return user
      ? { user: toAuthUser(user), passwordHash: user.passwordHash }
      : null;
  }

  async findPasswordHash(id: string): Promise<string | null> {
    const user = await this.repo.findOne({
      where: { id },
      select: { id: true, passwordHash: true },
    });
    return user?.passwordHash ?? null;
  }

  async updatePasswordHash(
    id: string,
    passwordHash: string,
    changedAt?: Date,
  ): Promise<void> {
    await this.repo.update(
      { id },
      changedAt
        ? { passwordHash, passwordChangedAt: changedAt }
        : { passwordHash },
    );
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete({ id });
  }
}

function toAuthUser(user: User): AuthUser {
  return {
    id: user.id,
    email: user.email,
    passwordChangedAt: user.passwordChangedAt,
    createdAt: user.createdAt,
  };
}
