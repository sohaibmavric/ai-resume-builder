import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { Response } from 'express';
import { z } from 'zod';
import { designSettingsSchema, resumeContentSchema } from '../ai/schemas/resume-content.schema.js';
import { findFont, findTemplate, findTheme } from '../rendering/catalog.js';
import { TemplateRenderer } from '../rendering/template-renderer.js';
import type { AuthUser } from '../users/users.repository.js';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { JobsService } from '../jobs/jobs.service.js';
import { APPLICATION_STATUSES } from './entities.js';
import { CompareService, type RevisionComparison } from './compare.service.js';
import { MAX_INSTRUCTION_CHARS } from '../ai/tailoring/tailoring-pipeline.service.js';
import { resolveRecommendations } from './recommendations.js';
import { RevisionService } from './revision.service.js';
import {
  ResumesService,
  type ResumeDetail,
  type ResumeSummary,
} from './resumes.service.js';

const idSchema = z.uuid();
const sectionKeySchema = z.string().min(1).max(80);

const bulletActionSchema = z.strictObject({
  action: z.enum(['accept', 'reject', 'edit', 'lock', 'unlock']),
  text: z.string().max(500).optional(),
});

const regenerateSchema = z
  .strictObject({
    /** Id of a recommendation on the current revision; its text becomes the instruction. */
    recommendationId: z.string().min(1).max(64).optional(),
    /** Free-text improvement to apply (rephrase/reorder only), max 400 chars. */
    instruction: z.string().trim().min(1).max(400).optional(),
  })
  .optional();

const applyRecommendationsSchema = z.strictObject({
  recommendationIds: z.array(z.string().min(1).max(64)).min(1).max(12),
});

const sectionLockSchema = z.strictObject({ locked: z.boolean() });

/** If-Match carries the revision number the client last saw. */
function revisionFromIfMatch(value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const n = Number(value.replace(/^W\//, '').replace(/"/g, ''));
  if (!Number.isInteger(n) || n < 1)
    throw new ApiException(422, 'VALIDATION_FAILED', 'Invalid If-Match header');
  return n;
}

const REGENERABLE = new Set(['experience', 'summary']);

/** Numbers several recommendations into one instruction without exceeding the writer's limit. */
export function packInstructions(items: Array<{ id: string; text: string }>): { instruction: string; ids: string[] } {
  if (items.length === 1) return { instruction: items[0]!.text.slice(0, MAX_INSTRUCTION_CHARS), ids: [items[0]!.id] };
  const ids: string[] = [];
  let instruction = '';
  for (const [i, item] of items.entries()) {
    const next = `${instruction ? `${instruction} ` : ''}${i + 1}) ${item.text}`;
    if (next.length > MAX_INSTRUCTION_CHARS) continue;
    instruction = next;
    ids.push(item.id);
  }
  // Even the first one alone is too long once numbered: fall back to it unnumbered (its text is <= 400 chars).
  return ids.length ? { instruction, ids } : { instruction: items[0]!.text.slice(0, MAX_INSTRUCTION_CHARS), ids: [items[0]!.id] };
}
/** Full design with ids checked against the catalog (FR-051 bounds come from the schema). */
const designSchema = designSettingsSchema
  .refine((d) => !!findTemplate(d.templateId), { path: ['templateId'], message: 'Unknown template' })
  .refine((d) => !!findTheme(d.themeId), { path: ['themeId'], message: 'Unknown theme' })
  .refine((d) => !!findFont(d.fontId), { path: ['fontId'], message: 'Unknown font' });

const previewSchema = z.strictObject({
  design: designSettingsSchema.partial().optional(),
  content: z.unknown().optional(),
});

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
  constructor(
    private readonly resumes: ResumesService,
    private readonly revisions: RevisionService,
    private readonly jobs: JobsService,
    private readonly renderer: TemplateRenderer,
    private readonly comparer: CompareService,
  ) {}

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

  /** Compare two revisions (same or different resumes). Declared before ':id' so "compare" is not taken as an id. */
  @Get('compare')
  compare(
    @CurrentUser() user: AuthUser,
    @Query('a', { schema: idSchema }) a: string,
    @Query('b', { schema: idSchema }) b: string,
  ): Promise<RevisionComparison> {
    return this.comparer.compare(user.id, a, b);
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

  @Get(':id/revisions')
  listRevisions(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ) {
    return this.revisions.list(user.id, id);
  }

  @Patch(':id/bullets/:bulletId')
  async bulletAction(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Param('bulletId', { schema: z.string().min(1).max(120) }) bulletId: string,
    @Body({ schema: bulletActionSchema })
    body: z.infer<typeof bulletActionSchema>,
    @Headers('if-match') ifMatch?: string,
  ): Promise<ResumeDetail> {
    await this.revisions.bulletAction(
      user.id,
      id,
      bulletId,
      body.action,
      body.text,
      revisionFromIfMatch(ifMatch),
    );
    return this.resumes.get(user.id, id);
  }

  @Put(':id/content')
  async saveContent(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch?: string,
  ): Promise<ResumeDetail> {
    await this.revisions.saveContent(
      user.id,
      id,
      body,
      revisionFromIfMatch(ifMatch),
    );
    return this.resumes.get(user.id, id);
  }

  @Patch(':id/sections/:sectionKey')
  async lockSection(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Param('sectionKey', { schema: sectionKeySchema }) sectionKey: string,
    @Body({ schema: sectionLockSchema })
    body: z.infer<typeof sectionLockSchema>,
    @Headers('if-match') ifMatch?: string,
  ): Promise<ResumeDetail> {
    await this.revisions.setSectionLock(
      user.id,
      id,
      sectionKey,
      body.locked,
      revisionFromIfMatch(ifMatch),
    );
    return this.resumes.get(user.id, id);
  }

  /** AI regeneration of one section (FR-041). Locked content is preserved. Counts toward the daily AI quota. */
  @Post(':id/sections/:sectionKey/regenerate')
  @HttpCode(202)
  async regenerate(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Param('sectionKey', { schema: sectionKeySchema }) sectionKey: string,
    @Body({ schema: regenerateSchema }) body?: z.infer<typeof regenerateSchema>,
  ): Promise<{ jobId: string; subjectId: string }> {
    const { revision } = await this.revisions.current(user.id, id);
    let instruction = body?.instruction;
    if (body?.recommendationId) {
      const rec = resolveRecommendations(revision.atsReport.recommendations).find((r) => r.id === body.recommendationId);
      if (!rec) throw new ApiException(404, 'RECOMMENDATION_NOT_FOUND', 'That recommendation is no longer on this resume');
      if (rec.kind !== 'rewrite' || rec.section !== sectionKey)
        throw new ApiException(422, 'RECOMMENDATION_NOT_APPLICABLE', 'This recommendation needs new information from you');
      instruction = rec.message;
    }
    if (!REGENERABLE.has(sectionKey)) {
      throw new ApiException(
        422,
        'SECTION_NOT_REGENERABLE',
        'Only the summary and experience sections can be regenerated',
      );
    }
    const locked =
      sectionKey === 'summary'
        ? revision.content.summary?.locked
        : revision.content.sections.find((s) => s.key === sectionKey)?.locked;
    if (locked)
      throw new ApiException(
        409,
        'SECTION_LOCKED',
        'Unlock this section to regenerate it',
      );
    const job = await this.jobs.enqueue(user.id, 'regenerate_section', {
      subjectId: id,
      input: {
        resumeId: id,
        sectionKey,
        ...(instruction ? { instruction } : {}),
        ...(body?.recommendationId ? { recommendationId: body.recommendationId } : {}),
        expectedRevision: revision.revisionNumber,
      },
    });
    return { jobId: job.id, subjectId: id };
  }

  /**
   * Applies several rewrite-kind recommendations as ONE new revision (summary first, then experience). Same job,
   * guardrails and quota as section regeneration.
   */
  @Post(':id/recommendations/apply')
  @HttpCode(202)
  async applyRecommendations(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: applyRecommendationsSchema }) body: z.infer<typeof applyRecommendationsSchema>,
  ): Promise<{ jobId: string; subjectId: string }> {
    const { revision } = await this.revisions.current(user.id, id);
    const done = new Set(revision.atsReport.appliedRecommendationIds ?? []);
    const picked = body.recommendationIds.map((rid) => {
      const rec = resolveRecommendations(revision.atsReport.recommendations).find((r) => r.id === rid);
      if (!rec) throw new ApiException(404, 'RECOMMENDATION_NOT_FOUND', 'That recommendation is no longer on this resume');
      if (rec.kind !== 'rewrite' || !REGENERABLE.has(rec.section ?? ''))
        throw new ApiException(422, 'RECOMMENDATION_NOT_APPLICABLE', 'This recommendation needs new information from you');
      return rec;
    }).filter((r) => !done.has(r.id ?? ''));
    if (!picked.length) throw new ApiException(422, 'RECOMMENDATION_NOT_APPLICABLE', 'Nothing left to apply');
    // One step per section. Recommendations are numbered into one instruction that must fit the writer's limit;
    // only the ones that fit are included (and so can be marked applied). The rest stay open for the next run.
    const steps = ['summary', 'experience'].flatMap((section) => {
      const recs = picked.filter((r) => r.section === section);
      if (!recs.length) return [];
      const locked = section === 'summary' ? revision.content.summary?.locked : revision.content.sections.find((s) => s.key === section)?.locked;
      if (locked) throw new ApiException(409, 'SECTION_LOCKED', 'Unlock this section to regenerate it');
      const fitted = packInstructions(recs.map((r) => ({ id: r.id!, text: r.message })));
      return [{ sectionKey: section, instruction: fitted.instruction, recommendationId: fitted.ids.join(',') }];
    });
    const job = await this.jobs.enqueue(user.id, 'regenerate_section', {
      subjectId: id,
      input: { resumeId: id, steps, expectedRevision: revision.revisionNumber },
    });
    return { jobId: job.id, subjectId: id };
  }

  /** Restores an earlier revision as a new revision (undo). */
  @Post(':id/revisions/:revisionId/restore')
  async restore(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Param('revisionId', { schema: idSchema }) revisionId: string,
    @Headers('if-match') ifMatch?: string,
  ): Promise<ResumeDetail> {
    const expected = revisionFromIfMatch(ifMatch);
    if (expected === undefined) throw new ApiException(428, 'PRECONDITION_REQUIRED', 'If-Match with the revision you are viewing is required');
    await this.revisions.restore(user.id, id, revisionId, expected);
    return this.resumes.get(user.id, id);
  }

  /** Live preview (FR-052): the exact HTML the PDF is printed from, for unsaved design/content. */
  @Post(':id/preview')
  @HttpCode(200)
  async preview(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: previewSchema }) body: z.infer<typeof previewSchema>,
    @Res() res: Response,
  ): Promise<void> {
    const { revision } = await this.revisions.current(user.id, id);
    let content = revision.content;
    if (body.content !== undefined) {
      const parsed = resumeContentSchema.safeParse(body.content);
      if (!parsed.success) throw new ApiException(422, 'VALIDATION_FAILED', 'Invalid resume content');
      content = parsed.data;
    }
    const html = this.renderer.render(content, { ...revision.design, ...body.design });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    // Rendered inside a sandboxed iframe; the document itself must never run scripts or load anything.
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:");
    res.send(html);
  }

  @Put(':id/design')
  async saveDesign(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: designSchema }) body: z.infer<typeof designSchema>,
    @Headers('if-match') ifMatch?: string,
  ): Promise<ResumeDetail> {
    await this.revisions.setDesign(user.id, id, body, revisionFromIfMatch(ifMatch));
    return this.resumes.get(user.id, id);
  }

  @Post(':id/duplicate')
  duplicate(@CurrentUser() user: AuthUser, @Param('id', { schema: idSchema }) id: string): Promise<ResumeDetail> {
    return this.resumes.duplicate(user.id, id);
  }
}
