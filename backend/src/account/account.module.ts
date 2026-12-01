import { Global, Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AccountDataRegistry } from './account-data.registry.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';

/** Global so any feature module can register its export/purge contributor. */
@Global()
@Module({
  imports: [UsersModule],
  controllers: [AccountController],
  providers: [AccountService, AccountDataRegistry],
  exports: [AccountDataRegistry],
})
export class AccountModule {}
