import { Injectable, Module } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  AccountDataRegistry,
  type AccountDataContributor,
} from '../account/account-data.registry.js';
import { MatchScoreService } from '../matching/match-score.service.js';
import { ProfileModule } from '../profile/profile.module.js';
import { AnalyzeJdHandler } from './analyze-jd.handler.js';
import { JobDescription } from './job-description.entity.js';
import { JobDescriptionsController } from './job-descriptions.controller.js';
import { JobDescriptionsService } from './job-descriptions.service.js';

/** JDs cascade with the user; exported with their analysis. */
@Injectable()
export class JobDescriptionsDataContributor implements AccountDataContributor {
  readonly exportKey = 'jobDescriptions';

  constructor(
    @InjectRepository(JobDescription)
    private readonly jds: Repository<JobDescription>,
    registry: AccountDataRegistry,
  ) {
    registry.register(this);
  }

  async export(userId: string): Promise<unknown> {
    const rows = await this.jds.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
    return rows.map(({ userId: _u, textHash: _h, ...jd }) => jd);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([JobDescription]), ProfileModule],
  controllers: [JobDescriptionsController],
  providers: [
    JobDescriptionsService,
    AnalyzeJdHandler,
    MatchScoreService,
    JobDescriptionsDataContributor,
  ],
  exports: [JobDescriptionsService, MatchScoreService],
})
export class JobDescriptionsModule {}
