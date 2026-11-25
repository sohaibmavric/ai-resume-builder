import { Module } from '@nestjs/common';
import { ProfileDataContributor } from './profile-data.contributor.js';
import { ProfileController } from './profile.controller.js';
import { ProfileRepository } from './profile.repository.js';
import { ProfileService } from './profile.service.js';
import { ProfileWriter } from './profile.writer.js';

@Module({
  controllers: [ProfileController],
  providers: [
    ProfileService,
    ProfileRepository,
    ProfileWriter,
    ProfileDataContributor,
  ],
  exports: [ProfileService, ProfileRepository, ProfileWriter],
})
export class ProfileModule {}
