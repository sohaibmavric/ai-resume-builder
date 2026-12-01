import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import {
  AccountDataRegistry,
  type AccountDataContributor,
} from '../account/account-data.registry.js';
import { StoragePort } from '../storage/storage.port.js';
import { ResumeUpload } from './resume-upload.entity.js';

/** Rows cascade with the user; stored files are deleted after the deletion commits. */
@Injectable()
export class UploadsDataContributor implements AccountDataContributor {
  readonly exportKey = 'uploads';

  constructor(
    @InjectRepository(ResumeUpload)
    private readonly uploads: Repository<ResumeUpload>,
    private readonly storage: StoragePort,
    registry: AccountDataRegistry,
  ) {
    registry.register(this);
  }

  async export(userId: string): Promise<unknown> {
    const rows = await this.uploads.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
    return rows.map((u) => ({
      id: u.id,
      originalFilename: u.originalFilename,
      mimeType: u.mimeType,
      sizeBytes: u.sizeBytes,
      status: u.status,
      createdAt: u.createdAt,
      extractedText: u.extractedText,
      parsedDraft: u.draft,
      note: 'Original files can be downloaded individually from the Profile page.',
    }));
  }

  async purge(
    userId: string,
    manager: EntityManager,
  ): Promise<() => Promise<void>> {
    const rows = await manager.find(ResumeUpload, {
      where: { userId },
      select: { id: true, storageKey: true },
    });
    const keys = rows.map((r) => r.storageKey);
    return async () => {
      for (const key of keys) await this.storage.delete(key);
    };
  }
}
