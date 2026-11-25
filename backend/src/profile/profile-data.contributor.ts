import { Injectable } from '@nestjs/common';
import {
  AccountDataRegistry,
  type AccountDataContributor,
} from '../account/account-data.registry.js';
import { ProfileService } from './profile.service.js';

/** Profile rows cascade with the user; export is the full profile view. */
@Injectable()
export class ProfileDataContributor implements AccountDataContributor {
  readonly exportKey = 'profile';

  constructor(
    private readonly profiles: ProfileService,
    registry: AccountDataRegistry,
  ) {
    registry.register(this);
  }

  export(userId: string): Promise<unknown> {
    return this.profiles.get(userId);
  }
}
