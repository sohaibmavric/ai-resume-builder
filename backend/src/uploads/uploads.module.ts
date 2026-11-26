import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProfileModule } from '../profile/profile.module.js';
import { ParseUploadHandler } from './parse-upload.handler.js';
import { ProfileMergeService } from './profile-merge.service.js';
import { ResumeUpload } from './resume-upload.entity.js';
import { TextExtractor } from './text-extractor.js';
import { UploadsDataContributor } from './uploads-data.contributor.js';
import { UploadsController } from './uploads.controller.js';
import { UploadsService } from './uploads.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([ResumeUpload]), ProfileModule],
  controllers: [UploadsController],
  providers: [
    UploadsService,
    TextExtractor,
    ProfileMergeService,
    ParseUploadHandler,
    UploadsDataContributor,
  ],
})
export class UploadsModule {}
