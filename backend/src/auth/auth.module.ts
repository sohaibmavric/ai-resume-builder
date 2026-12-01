import './auth.types.js';
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { JwtAuth } from './jwt-auth.provider.js';
import { RefreshTokenDataContributor } from './refresh-tokens/refresh-token-data.contributor.js';
import { TypeOrmRefreshTokenStore } from './refresh-tokens/typeorm-refresh-token.store.js';

/** AuthenticationModule.forRoot is configured in AppModule (it is global and owns the guard). */
@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [CredentialsService, JwtAuth, TypeOrmRefreshTokenStore, RefreshTokenDataContributor],
  exports: [CredentialsService],
})
export class AuthModule {}
