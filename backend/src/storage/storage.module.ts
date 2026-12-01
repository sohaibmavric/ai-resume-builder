import { Global, Module } from '@nestjs/common';
import { APP_ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { LocalDiskStorageAdapter } from './local-disk-storage.adapter.js';
import { StoragePort } from './storage.port.js';

@Global()
@Module({
  providers: [
    {
      provide: StoragePort,
      inject: [APP_ENV],
      useFactory: (env: Env): StoragePort =>
        new LocalDiskStorageAdapter(env.STORAGE_DIR),
    },
  ],
  exports: [StoragePort],
})
export class StorageModule {}
