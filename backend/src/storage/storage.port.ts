export interface StoredObject {
  key: string;
  sizeBytes: number;
}

/** Private file storage for user uploads (Constitution VI: outside the web root, random keys). */
export abstract class StoragePort {
  /** Stores bytes under a new random key and returns it. */
  abstract put(
    data: Buffer,
    options: { contentType: string },
  ): Promise<StoredObject>;
  abstract get(key: string): Promise<Buffer>;
  /** Idempotent: deleting a missing key is not an error. */
  abstract delete(key: string): Promise<void>;
}

export class StorageNotFoundError extends Error {}
