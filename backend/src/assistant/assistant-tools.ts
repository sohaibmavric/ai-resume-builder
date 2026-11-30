import { Injectable } from '@nestjs/common';
import { FabricationGuardrail } from '../ai/guardrails/fabrication.guardrail.js';
import { profileVocabulary } from '../ai/tailoring/tailoring-pipeline.service.js';
import type {
  KeywordCategory,
  KeywordImportance,
} from '../ai/schemas/jd-analysis.schema.js';
import {
  containsTerm,
  normalizeTerm,
  normalizeText,
  prepareCorpus,
} from '../matching/normalizer.js';
import type { SkillCategory } from '../profile/entities/sections.entity.js';
import type { ProfileAggregate } from '../profile/profile.view.js';
import type { ProposalPayload, ProposalType } from './assistant.schemas.js';
import {
  parseSkillIntents,
  splitClauses,
  splitSentenceClauses,
  splitSentences,
} from './skill-intents.js';

export interface JobGaps {
  jobDescriptionId: string;
  title: string | null;
  company: string | null;
  score: number;
  /** Required first, then preferred, then mentioned. */
  missing: Array<{
    term: string;
    importance: KeywordImportance;
    category: KeywordCategory;
  }>;
}

/**
 * Everything one agent turn may look at. Tools never write the profile: they only create proposals (FR-020)
 * through `createProposal`, which the service persists.
 */
export interface ToolContext {
  profile: ProfileAggregate;
  /** Every user message of the conversation, oldest first; the latest one is the message being answered. */
  userMessages: string[];
  /** The assistant message the latest user message replies to (null at the start). */
  lastAssistantMessage: string | null;
  /** Normalized keywords the user said they do not have. */
  declined: Set<string>;
  gaps: JobGaps | null;
  /** Proposals still pending in this conversation (including ones created earlier in this turn). */
  pending: Array<{ type: ProposalType; payload: ProposalPayload }>;
  /** Skill add/remove calls made this turn (`add:kafka`), whether created or blocked: the service fallback skips them. */
  attempted: Set<string>;
  createProposal(type: ProposalType, payload: ProposalPayload): Promise<string>;
  recordDeclined(normalizedKeyword: string): Promise<void>;
}

export type SkillBlockReason =
  | 'declined'
  | 'already_in_profile'
  | 'pending'
  | 'not_claimed'
  | 'not_in_profile';

export type ToolResult =
  | { ok: true; proposalId: string }
  | { blocked: string; reason?: SkillBlockReason };

const NEGATION =
  /\b(no|not|never|none|don'?t|do not|doesn'?t|haven'?t|have not|hasn'?t|didn'?t|did not|without|lack|remove|delete|drop|unfamiliar)\b/i;
const AFFIRMATIVE =
  /^\s*(yes|yeah|yep|yup|sure|correct|right|absolutely|definitely|of course|i do|i have|i did|i've|ive)\b/i;

const sentences = splitSentences;

const FIRST_PERSON =
  /\b(?:i|i've|ive|i'm|im|we|we've)\b|\bmy (?:experience|skills?|background|work|team|role|projects?|job|stack)\b/i;
const HYPOTHETICAL =
  /\b(?:wish|if|whether|would|could|might|maybe|perhaps|hope|hoping|should|planning to|plan to|want to|wanna|going to|learning|learn|studying|applying|applied to|heard of|heard about|interested in|interest in|looking to|trying to|curious|considering|exploring)\b/i;
const THIRD_PERSON =
  /\b(?:he|she|they|coworker|co-worker|colleague|friend|boss|manager|teammate|someone|people|everyone)\b/i;

/**
 * The truthfulness guards (spec US3, contracts/assistant.md). Pure apart from the two callbacks in the context,
 * so they are unit-tested without the SDK or a database.
 */
@Injectable()
export class AssistantTools {
  constructor(private readonly guardrail: FabricationGuardrail) {}

  profileOverview(ctx: ToolContext) {
    const p = ctx.profile;
    return {
      roles: p.experiences.map((e) => ({
        id: e.id,
        title: e.title,
        company: e.company,
        dates: `${e.startDate.slice(0, 7)} – ${e.isCurrent || !e.endDate ? 'present' : e.endDate.slice(0, 7)}`,
        bullets: e.bullets.map((b) => b.text),
      })),
      skills: p.skills.map((s) => ({ name: s.name, category: s.category })),
      certifications: p.certifications.map((c) => ({
        name: c.name,
        issuer: c.issuer,
      })),
    };
  }

  jobGaps(ctx: ToolContext) {
    if (!ctx.gaps) return null;
    const missing = ctx.gaps.missing.filter(
      (m) => !ctx.declined.has(normalizeTerm(m.term)),
    );
    return {
      title: ctx.gaps.title,
      company: ctx.gaps.company,
      matchScore: ctx.gaps.score,
      missing,
      declined: [...ctx.declined],
      /** Keywords whose "Add skill" card is on screen waiting for the user's own Approve / Reject. */
      awaitingApproval: ctx.pending.flatMap((p) =>
        p.type === 'add_skill' && 'name' in p.payload ? [p.payload.name] : [],
      ),
    };
  }

  async proposeAddSkill(
    ctx: ToolContext,
    input: { name: string; category: SkillCategory },
  ): Promise<ToolResult> {
    const name = input.name.trim();
    const key = normalizeTerm(name);
    if (!key) return { blocked: 'Empty skill name.' };
    ctx.attempted.add(`add:${key}`);
    if (ctx.declined.has(key))
      return {
        blocked: `The user said they do not have "${name}". Do not propose it.`,
        reason: 'declined',
      };
    if (ctx.profile.skills.some((s) => normalizeTerm(s.name) === key))
      return {
        blocked: `"${name}" is already in the profile skills.`,
        reason: 'already_in_profile',
      };
    if (this.hasPending(ctx, 'add_skill', key))
      return {
        blocked: `A proposal to add "${name}" is already waiting for the user's decision.`,
        reason: 'pending',
      };
    if (!this.userClaims(ctx, name))
      return {
        blocked: `The user has not said they have "${name}". Ask them first, in their own words; never assume.`,
        reason: 'not_claimed',
      };
    return {
      ok: true,
      proposalId: await ctx.createProposal('add_skill', {
        name,
        category: input.category,
      }),
    };
  }

  async proposeRemoveSkill(
    ctx: ToolContext,
    input: { name: string },
  ): Promise<ToolResult> {
    const key = normalizeTerm(input.name);
    ctx.attempted.add(`remove:${key}`);
    const skill = ctx.profile.skills.find((s) => normalizeTerm(s.name) === key);
    if (!skill)
      return {
        blocked: `"${input.name}" is not in the profile skills, so there is nothing to remove.`,
        reason: 'not_in_profile',
      };
    if (
      ctx.pending.some(
        (p) =>
          p.type === 'remove_skill' &&
          'skillId' in p.payload &&
          p.payload.skillId === skill.id,
      )
    )
      return {
        blocked: `A proposal to remove "${skill.name}" is already waiting for the user's decision.`,
        reason: 'pending',
      };
    return {
      ok: true,
      proposalId: await ctx.createProposal('remove_skill', {
        skillId: skill.id,
        name: skill.name,
      }),
    };
  }

  async proposeAddBullet(
    ctx: ToolContext,
    input: { experienceId: string; text: string },
  ): Promise<ToolResult> {
    const role = ctx.profile.experiences.find(
      (e) => e.id === input.experienceId,
    );
    if (!role)
      return {
        blocked:
          'That role id is not in the profile. Call get_profile_overview and use one of its role ids.',
      };
    const text = input.text.trim().replace(/\s+/g, ' ');
    if (!text) return { blocked: 'Empty bullet.' };
    if (text.length > 500)
      return { blocked: 'Bullet is longer than 500 characters; shorten it.' };
    const key = normalizeTerm(text);
    if (role.bullets.some((b) => normalizeTerm(b.text) === key))
      return { blocked: 'That bullet already exists on this role.' };
    if (this.hasPending(ctx, 'add_bullet', key))
      return {
        blocked: 'The same bullet is already waiting for the user’s decision.',
      };
    const violations = this.guardrail.checkBullet(
      text,
      {
        title: role.title,
        company: role.company,
        dates: [role.startDate, ...(role.endDate ? [role.endDate] : [])],
        bullets: [
          ...role.bullets.map((b) => b.text),
          ...this.claimSentences(ctx),
        ],
        skillsUsed: [
          ...role.bullets.flatMap((b) => b.skillsUsed),
          ...this.affirmedGapTerms(ctx),
        ],
      },
      profileVocabulary(ctx.profile),
    );
    if (violations.length)
      return {
        blocked: `The bullet contains facts the user did not state: ${violations.map((v) => v.detail).join('; ')}. Use only the user's own words and numbers, or ask them.`,
      };
    const roleLabel = `${role.title} at ${role.company}`.slice(0, 340);
    return {
      ok: true,
      proposalId: await ctx.createProposal('add_bullet', {
        experienceId: role.id,
        roleLabel,
        text,
      }),
    };
  }

  async proposeAddCertification(
    ctx: ToolContext,
    input: { name: string; issuer: string | null; issueDate: string | null },
  ): Promise<ToolResult> {
    const name = input.name.trim();
    if (!name) return { blocked: 'Empty certification name.' };
    const key = normalizeText(name);
    if (ctx.profile.certifications.some((c) => normalizeText(c.name) === key))
      return { blocked: `"${name}" is already in the profile certifications.` };
    if (this.hasPending(ctx, 'add_certification', normalizeTerm(name)))
      return {
        blocked: `A proposal to add "${name}" is already waiting for the user's decision.`,
      };
    if (ctx.declined.has(normalizeTerm(name)))
      return {
        blocked: `The user said they do not have "${name}". Do not propose it.`,
      };
    const said = normalizeText(this.claimSentences(ctx).join(' '));
    if (!said.includes(key))
      return {
        blocked: `The user has not named the certification "${name}". Ask for its exact name.`,
      };
    const issuer = input.issuer?.trim() || null;
    if (issuer && !said.includes(normalizeText(issuer)))
      return {
        blocked: `The user did not name the issuer "${issuer}". Ask, or leave the issuer empty.`,
      };
    const issueDate = input.issueDate?.trim() || null;
    if (issueDate && !/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(issueDate))
      return { blocked: 'Use YYYY or YYYY-MM for the issue date.' };
    if (issueDate && !said.includes(issueDate.slice(0, 4)))
      return {
        blocked: `The user did not say the year ${issueDate.slice(0, 4)}. Ask, or leave the date empty.`,
      };
    return {
      ok: true,
      proposalId: await ctx.createProposal('add_certification', {
        name,
        issuer,
        issueDate,
      }),
    };
  }

  async recordDeclinedKeyword(
    ctx: ToolContext,
    input: { keyword: string },
  ): Promise<{ ok: true } | { blocked: string }> {
    const key = normalizeTerm(input.keyword);
    if (!key) return { blocked: 'Empty keyword.' };
    if (!ctx.declined.has(key)) {
      ctx.declined.add(key);
      await ctx.recordDeclined(key);
    }
    return { ok: true };
  }

  /**
   * The user claims a term when a sentence of theirs names it without negation, or when they answer "yes" to an
   * assistant question that named a missing job keyword (the guided flow: "Do you have Kafka?" → "Yes, at Acme").
   */
  userClaims(ctx: ToolContext, term: string): boolean {
    const key = normalizeTerm(term);
    // An explicit command for this very skill ("please add Kafka to my skills") is a claim.
    if (
      ctx.userMessages.some((m) =>
        parseSkillIntents(m).some(
          (i) => i.kind === 'add' && normalizeTerm(i.name) === key,
        ),
      )
    )
      return true;
    if (
      this.skillClaimClauses(ctx).some((c) =>
        containsTerm(prepareCorpus(c), term),
      )
    )
      return true;
    return this.affirmedGapTerms(ctx).some((t) => normalizeTerm(t) === key);
  }

  /**
   * Clauses that vouch for a skill: first-person statements of fact ("I used Kafka at Acme"). Questions,
   * wishes, conditionals and statements about other people never do; a negation only disqualifies its own clause.
   */
  private skillClaimClauses(ctx: ToolContext): string[] {
    return ctx.userMessages
      .flatMap(splitSentences)
      .filter((s) => !/\?\s*$/.test(s))
      .flatMap(splitSentenceClauses)
      .filter(
        (c) =>
          !NEGATION.test(c) &&
          FIRST_PERSON.test(c) &&
          !HYPOTHETICAL.test(c) &&
          !THIRD_PERSON.test(c),
      );
  }

  /** User sentences without negation: the only text that can vouch for a new fact. */
  private claimSentences(ctx: ToolContext): string[] {
    return ctx.userMessages
      .flatMap(splitClauses)
      .filter((s) => !NEGATION.test(s));
  }

  /** Missing job keywords the latest user message affirmed in reply to an assistant question naming exactly them. */
  affirmedGapTerms(ctx: ToolContext): string[] {
    const latest = ctx.userMessages.at(-1);
    if (!ctx.gaps || !ctx.lastAssistantMessage || !latest) return [];
    const firstSentence = sentences(latest)[0] ?? '';
    if (!AFFIRMATIVE.test(latest) || NEGATION.test(firstSentence)) return [];
    const asked = prepareCorpus(ctx.lastAssistantMessage);
    const named = ctx.gaps.missing.filter((m) => containsTerm(asked, m.term));
    // A question about several keywords at once is ambiguous: a bare "yes" vouches for none of them.
    return named.length === 1 ? [named[0]!.term] : [];
  }

  private hasPending(
    ctx: ToolContext,
    type: ProposalType,
    key: string,
  ): boolean {
    return ctx.pending.some((p) => {
      if (p.type !== type) return false;
      const value =
        'text' in p.payload
          ? p.payload.text
          : 'name' in p.payload
            ? p.payload.name
            : '';
      return normalizeTerm(value) === key;
    });
  }
}
