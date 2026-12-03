import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ResumeRevision, TailoredResume } from '../resumes/entities.js';
import { User } from '../users/user.entity.js';
import { PublicShareController } from './public-share.controller.js';
import { ShareLink, ShareView } from './share-link.entity.js';
import { SharingController } from './sharing.controller.js';
import { SharingService } from './sharing.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([ShareLink, ShareView, TailoredResume, ResumeRevision, User])],
  controllers: [SharingController, PublicShareController],
  providers: [SharingService],
})
export class SharingModule {}
