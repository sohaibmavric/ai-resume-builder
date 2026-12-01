import './auth/auth.types.js';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthenticationModule } from '@nestjs/authentication';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccountModule } from './account/account.module.js';
import { AiModule } from './ai/ai.module.js';
import { AssistantModule } from './assistant/assistant.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ApiExceptionFilter } from './common/filters/api-exception.filter.js';
import { APP_ENV, AppConfigModule } from './config/config.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { JobDescriptionsModule } from './job-descriptions/job-descriptions.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { RenderingModule } from './rendering/rendering.module.js';
import { ResumesModule } from './resumes/resumes.module.js';
import { SharingModule } from './sharing/sharing.module.js';
import { StorageModule } from './storage/storage.module.js';
import { UploadsModule } from './uploads/uploads.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    AuthenticationModule.forRootAsync({
      inject: [APP_ENV],
      useFactory: (env: Env) => ({
        accessToken: {
          key: env.JWT_ACCESS_SECRET,
          ttl: env.JWT_ACCESS_TTL_SECONDS * 1000,
        },
        refreshToken: { ttl: `${env.REFRESH_TTL_DAYS}d`, absoluteTtl: '90d' },
        // Tests use a cheaper scrypt cost; production keeps the OWASP default (logN 17).
        password: env.NODE_ENV === 'test' ? { logN: 10 } : {},
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [APP_ENV],
      useFactory: (env: Env) => [
        { name: 'default', ttl: 60_000, limit: env.THROTTLE_DEFAULT_LIMIT },
      ],
    }),
    UsersModule,
    AccountModule,
    AuthModule,
    JobsModule,
    AiModule,
    StorageModule,
    ProfileModule,
    UploadsModule,
    JobDescriptionsModule,
    RenderingModule,
    ResumesModule,
    AssistantModule,
    SharingModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class AppModule {}
