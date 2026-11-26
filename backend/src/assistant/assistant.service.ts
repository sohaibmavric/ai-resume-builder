import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, QueryFailedError, type Repository } from 'typeorm';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { JobDescriptionsService } from '../job-descriptions/job-descriptions.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { ProfileRepository } from '../profile/profile.repository.js';
import { GENERAL_GREETING, kickoffMessage } from './assistant.prompt.js';
import type { ProposalPayload, ProposalType } from './assistant.schemas.js';
import type { JobGaps, ToolContext } from './assistant-tools.js';
import {
  AssistantConversation,
  AssistantMessage,
  ProfileChangeProposal,
} from './entities.js';
import { ProposalApplier } from './proposal-applier.service.js';
import { AssistantRunner } from './runners/assistant-runner.js';

/** SDK items kept for replay; older turns are dropped at a user-message boundary (plan R3). */
export const HISTORY_LIMIT = 40;

const IMPORTANCE_ORDER = { required: 0, preferred: 1, mentioned: 2 } as const;
const PG_UNIQUE_VIOLATION = '23505';

export interface ProposalView {
  id: string;
  type: ProposalType;
  payload: ProposalPayload;
  status: ProfileChangeProposal['status'];
  errorCode: string | null;
  sourceMessageIds: string[];
  createdAt: Date;
  decidedAt: Date | null;
}

export interface ConversationView {
  id: string;
  jobDescriptionId: string | null;
  job: {
    id: string;
    title: string | null;
    company: string | null;
    matchScore: number;
    missing: JobGaps['missing'];
  } | null;
  declinedKeywords: string[];
  messages: Array<{
    id: string;
    role: AssistantMessage['role'];
    text: string;
    createdAt: Date;
  }>;
  proposals: ProposalView[];
}

/** Keeps the last `limit` items, starting at a user message so tool calls are never split from their outputs. */
export function capHistory(items: unknown[], limit = HISTORY_LIMIT): unknown[] {
  if (items.length <= limit) return items;
  for (let i = items.length - limit; i < items.length; i += 1) {
    const item = items[i] as { role?: string; type?: string };
    if (
      item?.role === 'user' &&
      (item.type === undefined || item.type === 'message')
    )
      return items.slice(i);
  }
  return [];
}

@Injectable()
export class AssistantService {
  /** One turn per conversation at a time: history is read-modify-write. Single instance (as the job runner). */
  private readonly busy = new Set<string>();

  constructor(
    @InjectRepository(AssistantConversation)
    private readonly conversations: Repository<AssistantConversation>,
    @InjectRepository(AssistantMessage)
    private readonly messages: Repository<AssistantMessage>,
    @InjectRepository(ProfileChangeProposal)
    private readonly proposals: Repository<ProfileChangeProposal>,
    private readonly dataSource: DataSource,
    private readonly jds: JobDescriptionsService,
    private readonly jobs: JobsService,
    private readonly profiles: ProfileRepository,
    private readonly runner: AssistantRunner,
    private readonly applier: ProposalApplier,
  ) {
    // Each user message is one AI call: it shares the generation jobs' daily quota (FR-040).
    jobs.registerUsageSource((userId, since) =>
      this.countUserMessages(userId, since),
    );
  }

  async getConversation(
    userId: string,
    jobDescriptionId?: string | null,
  ): Promise<ConversationView> {
    const conversation = await this.getOrCreate(
      userId,
      jobDescriptionId ?? null,
    );
    return this.view(conversation);
  }

  async sendMessage(
    userId: string,
    jobDescriptionId: string | null | undefined,
    text: string,
  ): Promise<ConversationView> {
    const conversation = await this.getOrCreate(
      userId,
      jobDescriptionId ?? null,
    );
    if (this.busy.has(conversation.id))
      throw new ApiException(
        409,
        'ASSISTANT_BUSY',
        'The assistant is still answering your previous message.',
      );
    this.busy.add(conversation.id);
    try {
      await this.jobs.assertQuota(userId);
      const userMessage = await this.messages.save(
        this.messages.create({
          conversationId: conversation.id,
          role: 'user',
          text,
        }),
      );
      const context = await this.toolContext(conversation, userMessage);
      const result = await this.runner.turn({
        history: conversation.sdkHistory,
        message: text,
        context,
      });
      await this.dataSource.transaction(async (manager) => {
        await manager.save(AssistantMessage, {
          conversationId: conversation.id,
          role: 'assistant',
          text: result.reply.slice(0, 8000),
        });
        await manager.update(
          AssistantConversation,
          { id: conversation.id },
          {
            sdkHistory: capHistory(result.history) as object[],
            updatedAt: new Date(),
          },
        );
      });
      return this.view(
        await this.conversations.findOneByOrFail({ id: conversation.id }),
      );
    } finally {
      this.busy.delete(conversation.id);
    }
  }

  async approve(
    userId: string,
    proposalId: string,
    editedText?: string,
  ): Promise<ConversationView> {
    const proposal = await this.ownedProposal(userId, proposalId);
    if (editedText !== undefined && proposal.type !== 'add_bullet')
      throw new ApiException(
        422,
        'VALIDATION_FAILED',
        'Only bullet text can be edited.',
      );
    await this.applier.approve(userId, proposalId, editedText);
    return this.view(
      await this.conversations.findOneByOrFail({ id: proposal.conversationId }),
    );
  }

  async reject(userId: string, proposalId: string): Promise<ConversationView> {
    const proposal = await this.ownedProposal(userId, proposalId);
    await this.dataSource.transaction((manager) =>
      this.applier.reject(manager, userId, proposalId),
    );
    return this.view(
      await this.conversations.findOneByOrFail({ id: proposal.conversationId }),
    );
  }

  async clear(userId: string, jobDescriptionId?: string | null): Promise<void> {
    if (jobDescriptionId) await this.jds.findOwned(userId, jobDescriptionId);
    await this.conversations.delete({
      userId,
      jobDescriptionId: jobDescriptionId ?? IsNull(),
    });
  }

  /** Data export (FR-050). */
  async exportFor(userId: string): Promise<unknown> {
    const conversations = await this.conversations.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
    return Promise.all(
      conversations.map(async (c) => {
        const view = await this.view(c, false);
        return { ...view, job: undefined };
      }),
    );
  }

  private async getOrCreate(
    userId: string,
    jobDescriptionId: string | null,
  ): Promise<AssistantConversation> {
    if (jobDescriptionId) await this.jds.findOwned(userId, jobDescriptionId);
    const where = {
      userId,
      jobDescriptionId: jobDescriptionId ?? IsNull(),
    };
    const existing = await this.conversations.findOneBy(where);
    if (existing) return existing;
    const greeting = jobDescriptionId
      ? kickoffMessage(await this.requireGaps(userId, jobDescriptionId))
      : GENERAL_GREETING;
    try {
      return await this.dataSource.transaction(async (manager) => {
        const created = await manager.save(
          AssistantConversation,
          manager.create(AssistantConversation, { userId, jobDescriptionId }),
        );
        await manager.save(AssistantMessage, {
          conversationId: created.id,
          role: 'assistant',
          text: greeting,
        });
        return created;
      });
    } catch (error) {
      // Two tabs opened the assistant at once: the partial unique index lets one win.
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === PG_UNIQUE_VIOLATION
      )
        return this.conversations.findOneByOrFail(where);
      throw error;
    }
  }

  /** Live gaps: the match is recomputed against the current profile, so approved changes show at once (FR-031). */
  private async gaps(
    userId: string,
    jobDescriptionId: string,
  ): Promise<JobGaps | null> {
    const jd = await this.jds.get(userId, jobDescriptionId);
    if (!jd.match) return null;
    return {
      jobDescriptionId,
      title: jd.title,
      company: jd.company,
      score: jd.match.score,
      missing: [...jd.match.missing]
        .sort(
          (a, b) =>
            IMPORTANCE_ORDER[a.importance] - IMPORTANCE_ORDER[b.importance] ||
            b.weight - a.weight,
        )
        .map(({ term, importance, category }) => ({
          term,
          importance,
          category,
        })),
    };
  }

  private async requireGaps(
    userId: string,
    jobDescriptionId: string,
  ): Promise<JobGaps> {
    const gaps = await this.gaps(userId, jobDescriptionId);
    if (!gaps)
      throw new ApiException(
        409,
        'JD_NOT_ANALYZED',
        'This job description has not been analyzed yet. Try again in a moment.',
      );
    return gaps;
  }

  private async toolContext(
    conversation: AssistantConversation,
    userMessage: AssistantMessage,
  ): Promise<ToolContext> {
    const { userId, id: conversationId } = conversation;
    const [profile, history, pending, gaps] = await Promise.all([
      this.profiles.loadAggregate(userId),
      this.messages.find({
        where: { conversationId },
        order: { createdAt: 'ASC' },
      }),
      this.proposals.find({
        where: { conversationId, status: 'pending' },
        order: { createdAt: 'ASC' },
      }),
      conversation.jobDescriptionId
        ? this.gaps(userId, conversation.jobDescriptionId)
        : Promise.resolve(null),
    ]);
    const before = history.filter((m) => m.id !== userMessage.id);
    const declined = new Set(conversation.declinedKeywords);
    return {
      profile,
      userMessages: [
        ...before.filter((m) => m.role === 'user').map((m) => m.text),
        userMessage.text,
      ],
      lastAssistantMessage:
        before.filter((m) => m.role === 'assistant').at(-1)?.text ?? null,
      declined,
      gaps,
      pending: pending.map((p) => ({ type: p.type, payload: p.payload })),
      createProposal: async (type, payload) => {
        const saved = await this.proposals.save(
          this.proposals.create({
            conversationId,
            userId,
            type,
            payload,
            sourceMessageIds: [userMessage.id],
          }),
        );
        return saved.id;
      },
      recordDeclined: async (keyword) => {
        await this.conversations
          .createQueryBuilder()
          .update()
          .set({
            declinedKeywords: () =>
              `array_append("declined_keywords", :keyword)`,
          })
          .where('id = :id AND NOT (:keyword = ANY("declined_keywords"))', {
            id: conversationId,
            keyword,
          })
          .execute();
      },
    };
  }

  private async view(
    conversation: AssistantConversation,
    withJob = true,
  ): Promise<ConversationView> {
    const [messages, proposals] = await Promise.all([
      this.messages.find({
        where: { conversationId: conversation.id },
        order: { createdAt: 'ASC' },
      }),
      this.proposals.find({
        where: { conversationId: conversation.id },
        order: { createdAt: 'ASC' },
      }),
    ]);
    const jobId = conversation.jobDescriptionId;
    const gaps =
      withJob && jobId ? await this.gaps(conversation.userId, jobId) : null;
    return {
      id: conversation.id,
      jobDescriptionId: jobId,
      job: gaps
        ? {
            id: gaps.jobDescriptionId,
            title: gaps.title,
            company: gaps.company,
            matchScore: gaps.score,
            missing: gaps.missing,
          }
        : null,
      declinedKeywords: conversation.declinedKeywords,
      messages: messages.map(({ id, role, text, createdAt }) => ({
        id,
        role,
        text,
        createdAt,
      })),
      proposals: proposals.map(
        ({
          id,
          type,
          payload,
          status,
          errorCode,
          sourceMessageIds,
          createdAt,
          decidedAt,
        }) => ({
          id,
          type,
          payload,
          status,
          errorCode,
          sourceMessageIds,
          createdAt,
          decidedAt,
        }),
      ),
    };
  }

  private async ownedProposal(
    userId: string,
    id: string,
  ): Promise<ProfileChangeProposal> {
    const proposal = await this.proposals.findOneBy({ id, userId });
    if (!proposal)
      throw new ApiException(404, 'NOT_FOUND', 'Proposal not found');
    return proposal;
  }

  private countUserMessages(userId: string, since: Date): Promise<number> {
    return this.messages
      .createQueryBuilder('m')
      .innerJoin(AssistantConversation, 'c', 'c.id = m.conversation_id')
      .where(
        'c.user_id = :userId AND m.role = :role AND m.created_at >= :since',
        { userId, role: 'user', since },
      )
      .getCount();
  }
}
