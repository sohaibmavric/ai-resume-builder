import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { Response } from 'express';
import { z } from 'zod';
import { designSettingsSchema } from '../ai/schemas/resume-content.schema.js';
import type { AuthUser } from '../users/users.repository.js';
import { APPLICATION_STATUSES } from './entities.js';
import {
  ResumesService,
  type ResumeDetail,
  type ResumeSummary,
} from './resumes.service.js';

const idSchema = z.uuid();

const generateSchema = z.strictObject({
  jobDescriptionId: z.uuid(),
  name: z.string().trim().max(160).nullish(),
  targetPages: z.union([z.literal(1), z.literal(2)]).default(1),
  summaryVariantId: z.uuid().nullish(),
  design: designSettingsSchema.partial().optional(),
});

const listQuerySchema = z.object({
  q: z.string().max(100).optional(),
  status: z.enum(APPLICATION_STATUSES).optional(),
});

const updateSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(160).optional(),
    applicationStatus: z.enum(APPLICATION_STATUSES).optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.applicationStatus !== undefined,
    'Nothing to update',
  );

@Controller('resumes')
export class ResumesController {
  constructor(private readonly resumes: ResumesService) {}

  @Post()
  @HttpCode(202)
  generate(
    @CurrentUser() user: AuthUser,
    @Body({ schema: generateSchema }) body: z.infer<typeof generateSchema>,
  ) {
    return this.resumes.startGeneration(user.id, {
      jobDescriptionId: body.jobDescriptionId,
      name: body.name ?? null,
      targetPages: body.targetPages,
      summaryVariantId: body.summaryVariantId ?? null,
      design: body.design,
    });
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: listQuerySchema }) query: z.infer<typeof listQuerySchema>,
  ): Promise<ResumeSummary[]> {
    return this.resumes.list(user.id, query);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<ResumeDetail> {
    return this.resumes.get(user.id, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: updateSchema }) body: z.infer<typeof updateSchema>,
  ): Promise<ResumeDetail> {
    return this.resumes.update(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<void> {
    await this.resumes.remove(user.id, id);
  }

  @Get(':id/pdf')
  async pdf(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Query('revisionId', { schema: idSchema.optional() })
    revisionId: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.resumes.pdfFor(
      user.id,
      id,
      revisionId,
    );
    res.attachment(filename); // RFC 6266 encoding via the content-disposition package
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  }
}
