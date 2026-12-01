import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GenerationJob } from './generation-job.entity.js';
import { JobHandlerRegistry } from './job-handler.js';
import { JobsDataContributor } from './jobs-data.contributor.js';
import { JobsController } from './jobs.controller.js';
import { JobsService } from './jobs.service.js';

/** Global so feature modules can register handlers and enqueue without import cycles. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([GenerationJob])],
  controllers: [JobsController],
  providers: [JobsService, JobHandlerRegistry, JobsDataContributor],
  exports: [JobsService, JobHandlerRegistry],
})
export class JobsModule {}
