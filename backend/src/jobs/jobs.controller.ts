import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { z } from 'zod';
import type { AuthUser } from '../users/users.repository.js';
import { JobsService, type JobView } from './jobs.service.js';

@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get(':id')
  async findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<JobView> {
    const job = await this.jobs.findForUser(user.id, id);
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }
}
