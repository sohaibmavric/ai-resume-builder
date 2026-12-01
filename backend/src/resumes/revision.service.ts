import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type Repository } from 'typeorm';
import { FabricationGuardrail } from '../ai/guardrails/fabrication.guardrail.js';
import {
  resumeContentSchema,
  type DesignSettings,
  type ResumeBullet,
  type ResumeContent,
} from '../ai/schemas/resume-content.schema.js';
import { overallAtsScore } from '../ai/tailoring/format-checks.js';
import {
  profileVocabulary,
  TailoringPipelineService,
  yearsOfExperience,
} from '../ai/tailoring/tailoring-pipeline.service.js';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { JobDescriptionsService } from '../job-descriptions/job-descriptions.service.js';
import { profileCorpus } from '../matching/profile-text.js';
import { ProfileRepository } from '../profile/profile.repository.js';
import type { ProfileAggregate } from '../profile/profile.view.js';
import {
  ResumeRevision,
  TailoredResume,
  type GuardrailReport,
  type RevisionSource,
} from './entities.js';

export type BulletAction = 'accept' | 'reject' | 'edit' | 'lock' | 'unlock';

export interface SaveOptions {
  source: RevisionSource;
  /** If-Match: the revision number the client edited. */
  expectedRevision?: number;
  /** Re-fit to the page target (regeneration); user edits are never trimmed. */
  fit?: boolean;
  /** Extra guardrail findings to record with the new revision. */
  guardrail?: GuardrailReport;
  /** Replaces the applied-recommendation ids; by default the previous revision's are carried over. */
  appliedRecommendationIds?: string[];
}

type Mutator = (
  content: ResumeContent,
  design: DesignSettings,
) => { content: ResumeContent; design?: DesignSettings };

/**
 * Every change to a tailored resume becomes a new immutable revision (FR-070, US3): bullet actions, full content
 * saves, section locks, design changes and AI regeneration. Scores and format checks are recomputed on the real PDF.
 */
@Injectable()
export class RevisionService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(TailoredResume)
    private readonly resumes: Repository<TailoredResume>,
    @InjectRepository(ResumeRevision)
    private readonly revisions: Repository<ResumeRevision>,
    private readonly jds: JobDescriptionsService,
    private readonly profiles: ProfileRepository,
    private readonly pipeline: TailoringPipelineService,
    private readonly guardrail: FabricationGuardrail,
  ) {}

  async current(
    userId: string,
    resumeId: string,
  ): Promise<{ resume: TailoredResume; revision: ResumeRevision }> {
    const resume = await this.resumes.findOneBy({ id: resumeId, userId });
    if (!resume) throw new NotFoundException('Resume not found');
    const revision = resume.currentRevisionId
      ? await this.revisions.findOneBy({ id: resume.currentRevisionId })
      : null;
    if (!revision) throw new NotFoundException('Resume has no revision');
    return { resume, revision };
  }

  async list(userId: string, resumeId: string) {
    const { resume } = await this.current(userId, resumeId);
    const rows = await this.revisions.find({
      where: { tailoredResumeId: resume.id },
      order: { revisionNumber: 'DESC' },
      select: {
        id: true,
        revisionNumber: true,
        source: true,
        scoreAfter: true,
        pageCount: true,
        createdAt: true,
      },
    });
    return rows.map(
      ({ id, revisionNumber, source, scoreAfter, pageCount, createdAt }) => ({
        id,
        revisionNumber,
        source,
        scoreAfter,
        pageCount,
        createdAt,
      }),
    );
  }

  async bulletAction(
    userId: string,
    resumeId: string,
    bulletId: string,
    action: BulletAction,
    text: string | undefined,
    expectedRevision?: number,
  ): Promise<ResumeRevision> {
    if (action === 'edit' && !text?.trim()) {
      throw new ApiException(
        422,
        'VALIDATION_FAILED',
        'Text is required to edit a bullet',
        [{ field: 'text', message: 'Required' }],
      );
    }
    return this.save(
      userId,
      resumeId,
      (content) => {
        if (bulletId === 'summary') {
          if (!content.summary)
            throw new NotFoundException('This resume has no summary');
          applyAction(content.summary, action, text);
          return { content };
        }
        const bullet = findBullet(content, bulletId);
        if (!bullet) throw new NotFoundException('Bullet not found');
        applyAction(bullet, action, text);
        return { content };
      },
      { source: 'user_edit', expectedRevision },
    );
  }

  async saveContent(
    userId: string,
    resumeId: string,
    input: unknown,
    expectedRevision?: number,
  ): Promise<ResumeRevision> {
    // Ownership first: other users get 404 regardless of the body.
    await this.current(userId, resumeId);
    const parsed = resumeContentSchema.safeParse(input);
    if (!parsed.success) {
      throw new ApiException(
        422,
        'VALIDATION_FAILED',
        'Invalid resume content',
        parsed.error.issues
          .slice(0, 20)
          .map((i) => ({ field: i.path.join('.'), message: i.message })),
      );
    }
    return this.save(userId, resumeId, () => ({ content: parsed.data }), {
      source: 'user_edit',
      expectedRevision,
    });
  }

  async setSectionLock(
    userId: string,
    resumeId: string,
    sectionKey: string,
    locked: boolean,
    expectedRevision?: number,
  ): Promise<ResumeRevision> {
    return this.save(
      userId,
      resumeId,
      (content) => {
        if (sectionKey === 'summary') {
          if (!content.summary)
            throw new NotFoundException('This resume has no summary');
          content.summary.locked = locked;
          return { content };
        }
        const section = content.sections.find((s) => s.key === sectionKey);
        if (!section) throw new NotFoundException('Section not found');
        section.locked = locked;
        return { content };
      },
      { source: 'user_edit', expectedRevision },
    );
  }

  async setDesign(
    userId: string,
    resumeId: string,
    design: DesignSettings,
    expectedRevision?: number,
  ): Promise<ResumeRevision> {
    return this.save(userId, resumeId, (content) => ({ content, design }), {
      source: 'design_change',
      expectedRevision,
    });
  }

  /**
   * Restores an earlier revision as a NEW revision (history is append-only). Used to undo an applied recommendation.
   * The restored revision also restores which recommendations were applied at that point.
   */
  async restore(
    userId: string,
    resumeId: string,
    revisionId: string,
    expectedRevision?: number,
  ): Promise<ResumeRevision> {
    const { resume, revision: current } = await this.current(userId, resumeId);
    if (current.id === revisionId) throw new ApiException(409, 'ALREADY_CURRENT', 'That is already the current revision');
    const target = await this.revisions.findOneBy({ id: revisionId, tailoredResumeId: resume.id });
    if (!target) throw new NotFoundException('Revision not found');
    return this.save(userId, resumeId, () => ({ content: target.content, design: target.design }), {
      // No dedicated source value exists (the column is CHECK-constrained); a restore is recorded as the user's edit.
      source: 'user_edit',
      expectedRevision,
      appliedRecommendationIds: target.atsReport.appliedRecommendationIds ?? [],
    });
  }

  /**
   * Applies a change, flags unverifiable user edits, re-renders and re-scores, then appends the revision. The
   * revision counter is re-checked under a row lock so concurrent saves cannot both win (412 for the loser).
   */
  async save(
    userId: string,
    resumeId: string,
    mutate: Mutator,
    options: SaveOptions,
  ): Promise<ResumeRevision> {
    const { resume, revision } = await this.current(userId, resumeId);
    if (
      options.expectedRevision !== undefined &&
      options.expectedRevision !== revision.revisionNumber
    ) {
      throw new ApiException(
        412,
        'REVISION_CONFLICT',
        'This resume changed in another tab. Reload to see the latest version.',
      );
    }
    const changed = mutate(
      structuredClone(revision.content),
      structuredClone(revision.design),
    );
    const [jd, aggregate] = await Promise.all([
      this.jds.findOwned(userId, resume.jobDescriptionId),
      this.profiles.loadAggregate(userId),
    ]);
    if (!jd.analysis)
      throw new ApiException(
        409,
        'JD_NOT_READY',
        'The job description has no analysis',
      );
    const content = this.flagUnverified(changed.content, aggregate);

    const evaluated = await this.pipeline.evaluate({
      aggregate,
      analysis: jd.analysis,
      company: jd.company,
      content,
      design: changed.design ?? revision.design,
      targetPages: resume.targetPages,
      fit: options.fit ?? false,
    });

    return this.dataSource.transaction(async (manager) => {
      const locked = await manager.findOne(TailoredResume, {
        where: { id: resume.id, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked || locked.currentRevisionId !== revision.id) {
        throw new ApiException(
          412,
          'REVISION_CONFLICT',
          'This resume changed in another tab. Reload to see the latest version.',
        );
      }
      const saved = await manager.save(
        manager.create(ResumeRevision, {
          tailoredResumeId: resume.id,
          revisionNumber: locked.revisionCount + 1,
          source: options.source,
          content: evaluated.content,
          design: evaluated.design,
          scoreBefore: revision.scoreBefore,
          scoreAfter: evaluated.keywordReport.score,
          keywordReport: evaluated.keywordReport,
          atsReport: {
            overall: overallAtsScore(
              evaluated.keywordReport.score,
              evaluated.checks,
            ),
            checks: evaluated.checks,
            // Recommendations come from the AI review at generation time; edits keep them.
            recommendations: revision.atsReport.recommendations,
            ...((options.appliedRecommendationIds ?? revision.atsReport.appliedRecommendationIds)
              ? { appliedRecommendationIds: options.appliedRecommendationIds ?? revision.atsReport.appliedRecommendationIds }
              : {}),
          },
          guardrailReport: {
            violations: [...(options.guardrail?.violations ?? [])],
          },
          profileVersion: aggregate.profile.version,
          pageCount: evaluated.pageCount,
        }),
      );
      await manager.update(
        TailoredResume,
        { id: resume.id },
        {
          currentRevisionId: saved.id,
          revisionCount: locked.revisionCount + 1,
        },
      );
      return saved;
    });
  }

  /** User edits are allowed, but claims the profile cannot back are marked `unverified` (FR-042). */
  private flagUnverified(
    content: ResumeContent,
    a: ProfileAggregate,
  ): ResumeContent {
    const vocabulary = profileVocabulary(a);
    const corpus = Object.values(profileCorpus(a)).filter(
      (v): v is string => !!v,
    );
    for (const section of content.sections) {
      if (section.kind === 'experience') {
        for (const item of section.items) {
          const entry = a.experiences.find((e) => e.id === item.entryId);
          for (const bullet of item.bullets) {
            if (bullet.status !== 'edited') {
              delete bullet.unverified;
              continue;
            }
            const sources =
              entry?.bullets.filter((b) =>
                bullet.sourceBulletIds.includes(b.id),
              ) ?? [];
            const violations = entry
              ? this.guardrail.checkBullet(
                  bullet.text,
                  {
                    title: entry.title,
                    company: entry.company,
                    dates: [entry.startDate, entry.endDate ?? ''],
                    bullets: (sources.length ? sources : entry.bullets).map(
                      (b) => b.text,
                    ),
                    skillsUsed: entry.bullets.flatMap((b) => b.skillsUsed),
                  },
                  vocabulary,
                )
              : this.guardrail.checkSummary(
                  bullet.text,
                  corpus,
                  vocabulary,
                  yearsOfExperience(a),
                );
            bullet.unverified = violations.length > 0;
          }
        }
      } else if (section.kind === 'projects') {
        for (const bullet of section.items.flatMap((i) => i.bullets)) {
          if (bullet.status !== 'edited') continue;
          bullet.unverified =
            this.guardrail.checkSummary(
              bullet.text,
              corpus,
              vocabulary,
              yearsOfExperience(a),
            ).length > 0;
        }
      }
    }
    if (content.summary?.status === 'edited') {
      content.summary.unverified =
        this.guardrail.checkSummary(
          content.summary.text,
          corpus,
          vocabulary,
          yearsOfExperience(a),
        ).length > 0;
    } else if (content.summary) {
      delete content.summary.unverified;
    }
    return content;
  }
}

function findBullet(
  content: ResumeContent,
  bulletId: string,
): ResumeBullet | undefined {
  for (const section of content.sections) {
    if (section.kind === 'experience' || section.kind === 'projects') {
      for (const item of section.items) {
        const bullet = item.bullets.find((b) => b.id === bulletId);
        if (bullet) return bullet;
      }
    }
  }
  return undefined;
}

function applyAction(
  item: {
    text: string;
    original: string;
    status: ResumeBullet['status'];
    locked: boolean;
  },
  action: BulletAction,
  text: string | undefined,
): void {
  switch (action) {
    case 'accept':
      if (item.status === 'ai') item.status = 'accepted';
      break;
    case 'reject':
      item.text = item.original || item.text;
      item.status = 'rejected';
      break;
    case 'edit':
      item.text = text!.trim().slice(0, 500);
      item.status = item.text === item.original ? 'original' : 'edited';
      break;
    case 'lock':
      item.locked = true;
      break;
    case 'unlock':
      item.locked = false;
      break;
  }
}
