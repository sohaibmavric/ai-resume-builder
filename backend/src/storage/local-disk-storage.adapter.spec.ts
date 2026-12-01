import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalDiskStorageAdapter } from './local-disk-storage.adapter.js';
import { StorageNotFoundError } from './storage.port.js';

describe('LocalDiskStorageAdapter', () => {
  let dir: string;
  let storage: LocalDiskStorageAdapter;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'storage-'));
    storage = new LocalDiskStorageAdapter(dir);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('stores and reads back bytes under a random key', async () => {
    const { key, sizeBytes } = await storage.put(Buffer.from('hello'));
    expect(key).toMatch(/^[0-9a-f]{2}\/[0-9a-f-]{36}$/);
    expect(sizeBytes).toBe(5);
    expect((await storage.get(key)).toString()).toBe('hello');
  });

  it('gives different keys for identical content', async () => {
    const a = await storage.put(Buffer.from('x'));
    const b = await storage.put(Buffer.from('x'));
    expect(a.key).not.toBe(b.key);
  });

  it('deletes idempotently', async () => {
    const { key } = await storage.put(Buffer.from('x'));
    await storage.delete(key);
    await storage.delete(key);
    await expect(storage.get(key)).rejects.toBeInstanceOf(StorageNotFoundError);
  });

  it.each(['../etc/passwd', '/etc/passwd', 'ab/../../x', 'ab/not-a-uuid'])(
    'rejects unsafe key %s',
    async (key) => {
      await expect(storage.get(key)).rejects.toThrow('Invalid storage key');
    },
  );
});
