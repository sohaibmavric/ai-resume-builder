import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type RefreshTokenRecord,
  type RefreshTokenStore,
} from '@nestjs/authentication';
import { DataSource, IsNull, LessThan } from 'typeorm';

/** Families cannot outlive the absolute refresh lifetime (90d), so older revocations are no longer needed. */
const REVOCATION_RETENTION_MS = 91 * 24 * 60 * 60 * 1000;
import {
  RefreshTokenEntity,
  RefreshTokenFamilyRevocationEntity,
} from './refresh-token.entity.js';

/**
 * PostgreSQL store for @nestjs/authentication refresh tokens.
 * Verified against `authenticationStoreContract()` (test/integration/refresh-token-store.int-spec.ts).
 */
@Injectable()
export class TypeOrmRefreshTokenStore implements RefreshTokenStore {
  constructor(
    private readonly dataSource: DataSource,
    storage?: AuthenticationStorage,
  ) {
    storage?.registerSource({ refreshTokens: this });
  }

  private get tokens() {
    return this.dataSource.getRepository(RefreshTokenEntity);
  }

  private get revocations() {
    return this.dataSource.getRepository(RefreshTokenFamilyRevocationEntity);
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const row = await this.tokens.findOneBy({ id });
    return row ? toRecord(row) : undefined;
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    // Keep the table bounded: families past their absolute expiry are useless.
    await this.tokens.delete({ familyExpiresAt: LessThan(record.createdAt) });
    await this.revocations.delete({ revokedAt: LessThan(new Date(record.createdAt.getTime() - REVOCATION_RETENTION_MS)) });
    const row = this.tokens.create({
      id: record.id,
      familyId: record.familyId,
      userId: record.userId,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      familyExpiresAt: record.familyExpiresAt,
      usedAt: record.usedAt ?? null,
      claims: record.claims ?? null,
    });
    // Fresh random id per token, so this is always a plain INSERT.
    await this.tokens.save(row, { reload: false });
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    // One conditional write: of concurrent callers exactly one wins.
    const result = await this.tokens.update(
      { id, usedAt: IsNull() },
      { usedAt: at },
    );
    return (result.affected ?? 0) === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO refresh_token_family_revocations (family_id, user_id, revoked_at)
       SELECT $1::varchar, (SELECT user_id FROM refresh_tokens WHERE family_id = $1::varchar LIMIT 1), now()
       ON CONFLICT (family_id) DO NOTHING`,
      [familyId],
    );
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    return this.revocations.existsBy({ familyId });
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO refresh_token_family_revocations (family_id, user_id, revoked_at)
       SELECT DISTINCT family_id, user_id, now() FROM refresh_tokens WHERE user_id = $1::varchar
       ON CONFLICT (family_id) DO NOTHING`,
      [userId],
    );
  }
}

function toRecord(row: RefreshTokenEntity): RefreshTokenRecord {
  const record: RefreshTokenRecord = {
    id: row.id,
    familyId: row.familyId,
    userId: row.userId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    familyExpiresAt: row.familyExpiresAt,
  };
  // The contract wants absent optional fields, never null.
  if (row.usedAt) record.usedAt = row.usedAt;
  if (row.claims) record.claims = row.claims;
  return record;
}
