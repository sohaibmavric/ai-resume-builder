import type { DataSource, EntityManager } from 'typeorm';
import { ProfileRepository } from './profile.repository.js';

function fakeManager(transactional: boolean) {
  let inFlight = 0;
  let maxInFlight = 0;
  const find = async () => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight -= 1;
    return [];
  };
  const manager = {
    queryRunner: transactional ? {} : undefined,
    findOneBy: async () => ({ id: 'p1' }),
    find,
  } as unknown as EntityManager;
  return { manager, maxInFlight: () => maxInFlight };
}

describe('ProfileRepository.loadAggregate', () => {
  const repo = new ProfileRepository({} as DataSource);

  it('runs queries one at a time on a transactional manager (single pg client)', async () => {
    const { manager, maxInFlight } = fakeManager(true);
    await repo.loadAggregate('u1', manager);
    expect(maxInFlight()).toBe(1);
  });

  it('fans out on the pool-backed manager', async () => {
    const { manager, maxInFlight } = fakeManager(false);
    await repo.loadAggregate('u1', manager);
    expect(maxInFlight()).toBeGreaterThan(1);
  });
});
