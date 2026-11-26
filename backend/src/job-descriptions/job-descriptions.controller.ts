import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { Response } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../users/users.repository.js';
import {
  JobDescriptionsService,
  type JobDescriptionSummary,
  type JobDescriptionView,
} from './job-descriptions.service.js';

const idSchema = z.uuid();
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const createJdSchema = z.strictObject({
  text: z
    .string()
    .trim()
    .min(50, 'Paste the full job description (at least 50 characters)')
    .max(30_000),
  title: optional(160),
  company: optional(160),
  url: z
    .string()
    .trim()
    .max(1000)
    .regex(/^https?:\/\/\S+$/i, 'Must be an http(s) URL')
    .nullish()
    .or(z.literal(''))
    .transform((v) => v || null),
});

@Controller('job-descriptions')
export class JobDescriptionsController {
  constructor(private readonly jds: JobDescriptionsService) {}

  /** 202 + job for a new JD; 200 + the existing JD when the same text was saved before. */
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createJdSchema }) body: z.infer<typeof createJdSchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ jobId: string; subjectId: string } | JobDescriptionView> {
    const result = await this.jds.create(user.id, body);
    if (result.created) {
      res.status(202);
      return { jobId: result.jobId, subjectId: result.subjectId };
    }
    res.status(200);
    return result.jd;
  }

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<JobDescriptionSummary[]> {
    return this.jds.list(user.id);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<JobDescriptionView> {
    return this.jds.get(user.id, id);
  }

  @Post(':id/reanalyze')
  @HttpCode(202)
  reanalyze(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ) {
    return this.jds.reanalyze(user.id, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Query('cascade', { schema: z.stringbool().optional() }) cascade?: boolean,
  ): Promise<void> {
    await this.jds.remove(user.id, id, cascade ?? false);
  }
}
