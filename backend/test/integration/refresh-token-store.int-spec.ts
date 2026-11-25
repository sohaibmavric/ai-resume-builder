import 'reflect-metadata';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { DataSource } from 'typeorm';
import { inject } from 'vitest';
import { TypeOrmRefreshTokenStore } from '../../src/auth/refresh-tokens/typeorm-refresh-token.store.js';
import { buildDataSourceOptions } from '../../src/database/data-source.js';

/** Runs @nestjs/authentication's own store contract (incl. concurrent reuse races) against PostgreSQL. */
describe('TypeOrmRefreshTokenStore contract', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource({
      ...buildDataSourceOptions(inject('databaseUrl')),
      poolSize: 10,
    } as never);
    await dataSource.initialize();
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const cases = authenticationStoreContract(
    () => ({ refreshTokens: new TypeOrmRefreshTokenStore(dataSource) }),
    {
      contracts: ['refreshTokens'],
      concurrent: true,
    },
  );

  for (const testCase of cases) {
    it(testCase.name, () => testCase.run());
  }
});
