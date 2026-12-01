import { Injectable, Module } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import {
  AccountDataRegistry,
  type AccountDataContributor,
} from '../account/account-data.registry.js';
import { FabricationGuardrail } from '../ai/guardrails/fabrication.guardrail.js';
import { PageFitService } from '../ai/tailoring/page-fit.service.js';
import { TailoringPipelineService } from '../ai/tailoring/tailoring-pipeline.service.js';
import { JobDescriptionsModule } from '../job-descriptions/job-descriptions.module.js';
import { ProfileModule } from '../profile/profile.module.js';
import { ResumeRevision, TailoredResume } from './entities.js';
import { ResumesController } from './resumes.controller.js';
import { ResumesService } from './resumes.service.js';
import { RegenerateSectionHandler } from './regenerate-section.handler.js';
import { CompareService } from './compare.service.js';
import { RevisionService } from './revision.service.js';
import { TailorResumeHandler } from './tailor-resume.handler.js';

/** Resumes cascade with the user; export includes every revision. */
@Injectable()
export class ResumesDataContributor implements AccountDataContributor {
  readonly exportKey = 'resumes';

  constructor(
    @InjectRepository(TailoredResume)
    private readonly resumes: Repository<TailoredResume>,
    @InjectRepository(ResumeRevision)
    private readonly revisions: Repository<ResumeRevision>,
    registry: AccountDataRegistry,
  ) {
    registry.register(this);
  }

  async export(userId: string): Promise<unknown> {
    const resumes = await this.resumes.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
    const revisions = resumes.length
      ? await this.revisions.find({
          where: { tailoredResumeId: In(resumes.map((r) => r.id)) },
          order: { revisionNumber: 'ASC' },
        })
      : [];
    return resumes.map(({ userId: _u, ...r }) => ({
      ...r,
      revisions: revisions.filter((v) => v.tailoredResumeId === r.id),
    }));
  }
}

@Module({
  imports: [
    TypeOrmModule.forFeature([TailoredResume, ResumeRevision]),
    JobDescriptionsModule,
    ProfileModule,
  ],
  controllers: [ResumesController],
  providers: [
    ResumesService,
    TailorResumeHandler,
    RegenerateSectionHandler,
    RevisionService,
    CompareService,
    TailoringPipelineService,
    PageFitService,
    FabricationGuardrail,
    ResumesDataContributor,
  ],
  exports: [ResumesService],
})
export class ResumesModule {}
