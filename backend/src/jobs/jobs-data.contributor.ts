import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  AccountDataRegistry,
  type AccountDataContributor,
} from '../account/account-data.registry.js';
import { GenerationJob } from './generation-job.entity.js';

/** Jobs cascade with the user row; they are exported as an activity log. */
@Injectable()
export class JobsDataContributor implements AccountDataContributor {
  readonly exportKey = 'aiActivity';

  constructor(
    @InjectRepository(GenerationJob)
    private readonly jobs: Repository<GenerationJob>,
    registry: AccountDataRegistry,
  ) {
    registry.register(this);
  }

  async export(userId: string): Promise<unknown> {
    const jobs = await this.jobs.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
    return jobs.map((j) => ({
      id: j.id,
      type: j.type,
      status: j.status,
      subjectId: j.subjectId,
      errorCode: j.errorCode,
      createdAt: j.createdAt,
      finishedAt: j.finishedAt,
    }));
  }
}
