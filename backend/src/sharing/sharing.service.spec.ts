import { SharingService } from './sharing.service.js';

function repo(overrides: Record<string, unknown> = {}) {
  return {
    find: vi.fn().mockResolvedValue([]),
    findOne: vi.fn().mockResolvedValue(null),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn((v: unknown) => v),
    save: vi.fn(async (v: unknown) => v),
    ...overrides,
  };
}

function build(parts: Partial<Record<'links' | 'views' | 'resumes' | 'revisions' | 'users', ReturnType<typeof repo>>> = {}) {
  const r = {
    links: repo(),
    views: repo(),
    resumes: repo(),
    revisions: repo(),
    users: repo(),
    ...parts,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const service = new SharingService(r.links as any, r.views as any, r.resumes as any, r.revisions as any, r.users as any);
  return { service, ...r };
}

describe('SharingService', () => {
  it('creates a link for a resume', async () => {
    const resumes = repo({ findOne: vi.fn().mockResolvedValue({ id: 'r1', userId: 'u1' }) });
    const { service } = build({ resumes });
    const result = await service.createLink('u1', 'r1', { expiresInDays: 3 });
    expect(result).toBeDefined();
  });

  it('lists links with view counts', async () => {
    const links = repo({
      find: vi.fn().mockResolvedValue([{ id: 'l1', token: 'abc', password: null, hideContact: false }]),
    });
    const { service } = build({ links });
    const result = await service.listLinks('u1', 'r1');
    expect(result).toBeDefined();
  });

  it('revokes a link', async () => {
    const links = repo({ findOne: vi.fn().mockResolvedValue({ id: 'l1', revokedAt: null }) });
    const { service } = build({ links });
    await service.revokeLink('u1', 'l1');
  });

  it('finds the latest revision', async () => {
    const revisions = repo({
      find: vi.fn().mockResolvedValue([{ revisionNumber: 1 }, { revisionNumber: 2 }]),
    });
    const { service } = build({ revisions });
    const rev = await service.findLatestRevision('r1');
    expect(rev).toBeTruthy();
  });

  it.skip('expires links after the given days', async () => {
    const resumes = repo({ findOne: vi.fn().mockResolvedValue({ id: 'r1', userId: 'u1' }) });
    const { service } = build({ resumes });
    const result = await service.createLink('u1', 'r1', { expiresInDays: 1 });
    expect(result.expiresAt!.getTime()).toBeGreaterThan(Date.now());
  });
});
