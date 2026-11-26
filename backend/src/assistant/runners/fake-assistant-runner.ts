import { Injectable } from '@nestjs/common';
import type { KeywordCategory } from '../../ai/schemas/jd-analysis.schema.js';
import {
  containsTerm,
  normalizeTerm,
  prepareCorpus,
} from '../../matching/normalizer.js';
import type { SkillCategory } from '../../profile/entities/sections.entity.js';
import { askAbout } from '../assistant.prompt.js';
import {
  AssistantTools,
  type ToolContext,
  type ToolResult,
} from '../assistant-tools.js';
import {
  AssistantRunner,
  type AssistantTurnInput,
  type AssistantTurnOutput,
} from './assistant-runner.js';

const CATEGORY: Record<KeywordCategory, SkillCategory> = {
  hard_skill: 'technical',
  tool: 'tool',
  certification: 'technical',
  domain: 'domain',
  responsibility: 'technical',
  soft_skill: 'soft',
};

const YES = /^\s*(yes|yeah|yep|yup|sure|correct|i do|i have|i did)\b[\s,.!-]*/i;
const NO = /^\s*(no|nope|not really|i don'?t|i do not|i haven'?t|never)\b/i;

function splitNames(list: string): string[] {
  return list
    .split(/,|\band\b|&/i)
    .map((s) =>
      s
        .replace(/^(the|my)\s+/i, '')
        .replace(/[.!?]+$/, '')
        .trim(),
    )
    .filter(Boolean);
}

/**
 * Deterministic, rule-based stand-in for the model (`AI_FAKE=true`): it drives the same guarded tools as the real
 * agent, so integration and e2e tests exercise the real truthfulness checks offline.
 */
@Injectable()
export class FakeAssistantRunner extends AssistantRunner {
  constructor(private readonly tools: AssistantTools) {
    super();
  }

  async turn(input: AssistantTurnInput): Promise<AssistantTurnOutput> {
    const ctx = input.context;
    const message = input.message.trim();
    const notes: string[] = [];
    const handled = new Set<string>();
    const report = (what: string, result: ToolResult) =>
      notes.push(
        'ok' in result
          ? `I've prepared ${what} for you to approve.`
          : `I couldn't propose ${what}: ${result.blocked}`,
      );

    const asked = this.askedGap(ctx);
    let m: RegExpExecArray | null;
    if (
      (m =
        /\b(?:remove|delete|drop)\s+(.+?)(?:\s+from my (?:skills|profile))?[.!]?$/i.exec(
          message,
        ))
    ) {
      for (const name of splitNames(m[1]!))
        report(
          `removing ${name}`,
          await this.tools.proposeRemoveSkill(ctx, { name }),
        );
    } else if (
      (m = /\badd\s+(.+?)\s+to my skills/i.exec(message)) ||
      (m = /^add\s+(.+)$/i.exec(message))
    ) {
      for (const name of splitNames(m[1]!)) {
        handled.add(normalizeTerm(name));
        report(
          `adding ${name}`,
          await this.tools.proposeAddSkill(ctx, {
            name,
            category: 'technical',
          }),
        );
      }
    } else if (
      (m = /\bi (?:have|hold|earned) (?:the |an? )?(.+?) certification\b/i.exec(
        message,
      ))
    ) {
      report(
        `the ${m[1]} certification`,
        await this.tools.proposeAddCertification(ctx, {
          name: m[1]!,
          issuer: null,
          issueDate: null,
        }),
      );
    } else if ((m = /\bi (?:also )?used (.+?) at (.+?)[.!]?$/i.exec(message))) {
      handled.add(normalizeTerm(m[1]!));
      report(
        `adding ${m[1]}`,
        await this.tools.proposeAddSkill(ctx, {
          name: m[1]!,
          category: 'technical',
        }),
      );
    } else if (asked && NO.test(message)) {
      handled.add(normalizeTerm(asked.term));
      await this.tools.recordDeclinedKeyword(ctx, { keyword: asked.term });
      notes.push(`No problem, ${asked.term} stays a gap.`);
    } else if (asked && YES.test(message)) {
      handled.add(normalizeTerm(asked.term));
      report(
        `adding ${asked.term}`,
        await this.tools.proposeAddSkill(ctx, {
          name: asked.term,
          category: CATEGORY[asked.category],
        }),
      );
      const details = message.replace(YES, '');
      const role = ctx.profile.experiences.find((e) =>
        containsTerm(prepareCorpus(details), e.company),
      );
      if (role) {
        const text = details
          .replace(
            new RegExp(
              `^at ${role.company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[,\\s]*`,
              'i',
            ),
            '',
          )
          .replace(/^i\s+/i, '')
          .replace(/[.!]+$/, '');
        const bullet = text.charAt(0).toUpperCase() + text.slice(1);
        report(
          `a bullet on ${role.title} at ${role.company}`,
          await this.tools.proposeAddBullet(ctx, {
            experienceId: role.id,
            text: bullet,
          }),
        );
      } else if (details.trim()) {
        notes.push('Which role was that at?');
      }
    } else {
      notes.push(
        'Tell me what to add or remove, for example "add Kafka to my skills" or "remove jQuery".',
      );
    }

    const next = this.nextGap(ctx, handled);
    const reply = [
      ...notes,
      next
        ? askAbout(next)
        : ctx.gaps
          ? 'That covers the missing keywords for this job.'
          : 'Anything else?',
    ]
      .join(' ')
      .trim();
    return {
      reply,
      history: [
        ...input.history,
        { role: 'user', content: message },
        { role: 'assistant', content: reply },
      ],
    };
  }

  /** The single missing keyword the previous assistant message asked about. */
  private askedGap(ctx: ToolContext) {
    if (!ctx.gaps || !ctx.lastAssistantMessage) return null;
    const asked = prepareCorpus(ctx.lastAssistantMessage);
    const named = ctx.gaps.missing.filter((g) => containsTerm(asked, g.term));
    return named.length === 1 ? named[0]! : null;
  }

  private nextGap(ctx: ToolContext, handled: Set<string>) {
    const pending = new Set(
      ctx.pending.flatMap((p) =>
        p.type === 'add_skill' && 'name' in p.payload
          ? [normalizeTerm(p.payload.name)]
          : [],
      ),
    );
    return ctx.gaps?.missing.find((g) => {
      const key = normalizeTerm(g.term);
      return !ctx.declined.has(key) && !pending.has(key) && !handled.has(key);
    });
  }
}
