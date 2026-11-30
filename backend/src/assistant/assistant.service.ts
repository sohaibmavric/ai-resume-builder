import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  IsNull,
  MoreThanOrEqual,
  QueryFailedError,
  type EntityManager,
  type Repository,
} from 'typeorm';
import { normalizeTerm } from '../matching/normalizer.js';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { JobDescriptionsService } from '../job-descriptions/job-descriptions.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { ProfileRepository } from '../profile/profile.repository.js';
import { GENERAL_GREETING, kickoffMessage } from './assistant.prompt.js';
import { newGapCards, suggestableGaps } from './gap-cards.js';
import type { ProposalPayload, ProposalType } from './assistant.schemas.js';
import type { JobGaps, ToolContext } from './assistant-tools.js';
import {
  AssistantConversation,
  AssistantMessage,
  AssistantUsage,
  ProfileChangeProposal,
} from './entities.js';
import { SkillIntentFallback } from './skill-intent-fallback.js';
import { ProposalApplier } from './proposal-applier.service.js';
import { AssistantRunner } from './runners/assistant-runner.js';

/** SDK items kept for replay; older turns are dropped at a user-message boundary (plan R3). */
export const HISTORY_LIMIT = 40;

const IMPORTANCE_ORDER = { required: 0, preferred: 1, mentioned: 2 } as const;
const PG_UNIQUE_VIOLATION = '23505';
const PG_FOREIGN_KEY_VIOLATION = '23503';

function pgCode(error: unknown): string | undefined {
  return error instanceof QueryFailedError
    ? (error.driverError as { code?: string }).code
    : undefined;
}

/** A proposal created during a turn, persisted with the turn once it has succeeded. */
interface ProposalDraft {
  id: string;
  type: ProposalType;
  payload: ProposalPayload;
  createdAt: Date;
}

export interface ProposalView {
  id: string;
  type: ProposalType;
  payload: ProposalPayload;
  origin: ProfileChangeProposal['origin'];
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
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    @InjectRepository(AssistantConversation)
    private readonly conversations: Repository<AssistantConversation>,
    @InjectRepository(AssistantMessage)
    private readonly messages: Repository<AssistantMessage>,
    @InjectRepository(ProfileChangeProposal)
    private readonly proposals: Repository<ProfileChangeProposal>,
    @InjectRepository(AssistantUsage)
    private readonly usage: Repository<AssistantUsage>,
    private readonly dataSource: DataSource,
    private readonly jds: JobDescriptionsService,
    private readonly jobs: JobsService,
    private readonly profiles: ProfileRepository,
    private readonly runner: AssistantRunner,
    private readonly applier: ProposalApplier,
    private readonly fallback: SkillIntentFallback,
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
    // The gaps are computed once per request and shared by the sync and the view.
    const gaps = conversation.jobDescriptionId
      ? await this.syncGapCards(conversation)
      : undefined;
    return this.view(conversation, true, gaps);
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
      // The AI call costs money, so it counts even if it fails (written before the call, in the append-only log).
      // Known and accepted: assertQuota + save is not atomic, so simultaneous turns in different conversations of
      // one user can overshoot the daily limit by about one message. Not worth a lock for a soft cost cap.
      await this.usage.save(this.usage.create({ userId }));
      // Nothing of the turn is persisted until it has succeeded: no user message without a reply, no cards
      // without the message they answer. Ids are assigned up front so cards can reference the user message.
      const userMessage = { id: randomUUID(), text, createdAt: new Date() };
      const drafts: ProposalDraft[] = [];
      const context = await this.toolContext(conversation, userMessage, drafts);
      const result = await this.runner.turn({
        history: conversation.sdkHistory,
        message: text,
        context,
      });
      // The model sometimes answers in text instead of calling the tool: do what the user explicitly asked.
      const note = await this.fallbackNote(context, text, result.reply);
      const replyAt = new Date(
        Math.max(Date.now(), userMessage.createdAt.getTime() + 1),
      );
      await this.persistTurn(conversation, userMessage, drafts, {
        reply: result.reply,
        note,
        replyAt,
        history: result.history,
      });
      return this.view(
        await this.conversations.findOneByOrFail({ id: conversation.id }),
      );
    } finally {
      this.busy.delete(conversation.id);
    }
  }

  /**
   * Saves a finished turn atomically. Two turns of the same conversation (two tabs) can both draft the same
   * pending card; the partial unique index lets one win. The loser drops its duplicate drafts and retries so the
   * reply is still saved (never a 500). A conversation cleared under the turn (FK violation) is a 409.
   */
  private async persistTurn(
    conversation: AssistantConversation,
    userMessage: { id: string; text: string; createdAt: Date },
    drafts: ProposalDraft[],
    turn: {
      reply: string;
      note: string | null;
      replyAt: Date;
      history: unknown[];
    },
  ): Promise<void> {
    let attempt = drafts;
    for (let i = 0; ; i++) {
      try {
        await this.saveTurn(conversation, userMessage, attempt, turn);
        return;
      } catch (error) {
        const code = pgCode(error);
        if (code === PG_FOREIGN_KEY_VIOLATION)
          throw new ApiException(
            409,
            'ASSISTANT_BUSY',
            'The conversation was cleared while the assistant was answering. Please try again.',
          );
        if (code !== PG_UNIQUE_VIOLATION || i >= 1) throw error;
        attempt = await this.withoutPendingDuplicates(conversation.id, drafts);
      }
    }
  }

  private async withoutPendingDuplicates(
    conversationId: string,
    drafts: ProposalDraft[],
  ): Promise<ProposalDraft[]> {
    const pending = await this.proposals.find({
      where: { conversationId, status: 'pending' },
    });
    const keyOf = (type: string, payload: ProposalPayload) =>
      `${type}:${normalizeTerm(
        'skillId' in payload
          ? payload.skillId
          : 'text' in payload
            ? payload.text
            : 'name' in payload
              ? payload.name
              : '',
      )}`;
    const taken = new Set(pending.map((p) => keyOf(p.type, p.payload)));
    return drafts.filter((d) => !taken.has(keyOf(d.type, d.payload)));
  }

  private async saveTurn(
    conversation: AssistantConversation,
    userMessage: { id: string; text: string; createdAt: Date },
    drafts: ProposalDraft[],
    turn: {
      reply: string;
      note: string | null;
      replyAt: Date;
      history: unknown[];
    },
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.save(AssistantMessage, {
        id: userMessage.id,
        conversationId: conversation.id,
        role: 'user',
        text: userMessage.text,
        createdAt: userMessage.createdAt,
      });
      for (const draft of drafts)
        await manager.save(ProfileChangeProposal, {
          id: draft.id,
          conversationId: conversation.id,
          userId: conversation.userId,
          type: draft.type,
          payload: draft.payload,
          sourceMessageIds: [userMessage.id],
          createdAt: draft.createdAt,
        });
      await manager.save(AssistantMessage, {
        conversationId: conversation.id,
        role: 'assistant',
        text: turn.reply.slice(0, 8000),
        note: turn.note,
        createdAt: turn.replyAt,
      });
      await manager.update(
        AssistantConversation,
        { id: conversation.id },
        {
          sdkHistory: capHistory(turn.history) as object[],
          updatedAt: new Date(),
        },
      );
    });
  }

  /** Best effort: a failing fallback must never lose the model's turn. Never logs message content (PII). */
  private async fallbackNote(
    context: ToolContext,
    text: string,
    reply: string,
  ): Promise<string | null> {
    try {
      const notes = await this.fallback.apply(context, text, reply);
      return notes.length ? notes.join(' ').slice(0, 2000) : null;
    } catch (error) {
      this.logger.warn(
        `Skill intent fallback failed: ${(error as Error)?.name ?? 'Error'}`,
      );
      return null;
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
    await this.dataSource.transaction(async (manager) => {
      await this.applier.reject(manager, userId, proposalId);
      // Rejecting a suggested keyword card means "I don't have it": it stays a gap and is never suggested again.
      if (proposal.origin === 'gap' && 'name' in proposal.payload)
        await this.appendDeclined(
          manager,
          proposal.conversationId,
          normalizeTerm(proposal.payload.name),
        );
    });
    return this.view(
      await this.conversations.findOneByOrFail({ id: proposal.conversationId }),
    );
  }

  async clear(userId: string, jobDescriptionId?: string | null): Promise<void> {
    if (jobDescriptionId) await this.jds.findOwned(userId, jobDescriptionId);
    const where = { userId, jobDescriptionId: jobDescriptionId ?? IsNull() };
    const existing = await this.conversations.findOneBy(where);
    if (!existing) return;
    // Deleting under a running turn would break its writes (FK) and lose the reply.
    if (this.busy.has(existing.id))
      throw new ApiException(
        409,
        'ASSISTANT_BUSY',
        'The assistant is still answering your previous message.',
      );
    this.busy.add(existing.id);
    try {
      await this.conversations.delete({ id: existing.id });
    } finally {
      this.busy.delete(existing.id);
    }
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

  private async appendDeclined(
    manager: EntityManager,
    conversationId: string,
    keyword: string,
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(AssistantConversation)
      .set({
        declinedKeywords: () => `array_append("declined_keywords", :keyword)`,
      })
      .where('id = :id AND NOT (:keyword = ANY("declined_keywords"))', {
        id: conversationId,
        keyword,
      })
      .execute();
  }

  /**
   * One pending "Add skill" card per missing job keyword, required first (FR-010). Runs when a job conversation is
   * opened: creates them for a new conversation and adds only never-suggested keywords to an existing one (e.g.
   * after the job was re-analysed). A keyword that ever had a card (approved, rejected, failed) or is declined or
   * already in the profile gets none. No AI, no quota. Never throws: opening the panel must not fail on this.
   */
  private async syncGapCards(
    conversation: AssistantConversation,
  ): Promise<JobGaps | null | undefined> {
    const { id: conversationId, userId, jobDescriptionId } = conversation;
    if (!jobDescriptionId) return null;
    // undefined = not computed (the view then computes it itself).
    let gaps: JobGaps | null | undefined;
    try {
      gaps = await this.gaps(userId, jobDescriptionId);
      // Nothing missing that could be a card: no further reads or writes.
      if (!gaps || !suggestableGaps(gaps).length) return gaps;
      const [existing, profile] = await Promise.all([
        this.proposals.find({ where: { conversationId, type: 'add_skill' } }),
        this.profiles.loadAggregate(userId),
      ]);
      const skip = new Set<string>([
        ...conversation.declinedKeywords,
        ...profile.skills.map((s) => normalizeTerm(s.name)),
        ...existing.flatMap((p) =>
          'name' in p.payload ? [normalizeTerm(p.payload.name)] : [],
        ),
      ]);
      const cards = newGapCards(gaps, skip);
      if (!cards.length) return gaps;
      const anchor = await this.messages.findOne({
        where: { conversationId },
        order: { createdAt: 'ASC' },
      });
      if (!anchor) return gaps;
      const base = Date.now();
      await this.dataSource.transaction(async (manager) => {
        for (const [i, card] of cards.entries())
          await manager.save(ProfileChangeProposal, {
            conversationId,
            userId,
            type: 'add_skill',
            origin: 'gap',
            payload: { name: card.name, category: card.category },
            sourceMessageIds: [anchor.id],
            createdAt: new Date(base + i),
          });
      });
    } catch (error) {
      // Two tabs syncing at once: the unique index lets one win. Anything else is logged, never the content.
      if (!(
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === PG_UNIQUE_VIOLATION
      ))
        this.logger.warn(
          `Gap card sync failed: ${(error as Error)?.name ?? 'Error'}`,
        );
    }
    return gaps;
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
    userMessage: { id: string; text: string },
    drafts: ProposalDraft[],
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
    const pendingList = pending.map((p) => ({
      type: p.type,
      payload: p.payload,
    }));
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
      pending: pendingList,
      attempted: new Set<string>(),
      // Synchronous on purpose: the agent SDK runs a response's tool calls concurrently, and the guards read
      // `pending` right before calling this, so the reservation must happen before any await.
      createProposal: (type, payload) => {
        const id = randomUUID();
        const last = drafts.at(-1)?.createdAt.getTime() ?? 0;
        drafts.push({
          id,
          type,
          payload,
          createdAt: new Date(Math.max(Date.now(), last + 1)),
        });
        pendingList.push({ type, payload });
        return Promise.resolve(id);
      },
      recordDeclined: (keyword) =>
        this.appendDeclined(this.dataSource.manager, conversationId, keyword),
    };
  }

  private async view(
    conversation: AssistantConversation,
    withJob = true,
    knownGaps?: JobGaps | null,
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
      knownGaps !== undefined
        ? knownGaps
        : withJob && jobId
          ? await this.gaps(conversation.userId, jobId)
          : null;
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
      messages: messages.map(({ id, role, text, note, createdAt }) => ({
        id,
        role,
        text: note ? `${text} ${note}`.trim() : text,
        createdAt,
      })),
      proposals: proposals.map(
        ({
          id,
          type,
          payload,
          origin,
          status,
          errorCode,
          sourceMessageIds,
          createdAt,
          decidedAt,
        }) => ({
          id,
          type,
          payload,
          origin,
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
    return this.usage.count({
      where: { userId, createdAt: MoreThanOrEqual(since) },
    });
  }
}
