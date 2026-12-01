import { Injectable } from '@nestjs/common';
import { containsTerm, prepareCorpus } from '../../matching/normalizer.js';
import {
  AssistantTools,
  type ToolContext,
  type ToolResult,
} from '../assistant-tools.js';
import { parseSkillIntents, skillCategoryFor } from '../skill-intents.js';
import {
  AssistantRunner,
  type AssistantTurnInput,
  type AssistantTurnOutput,
} from './assistant-runner.js';

const YES = /^\s*(yes|yeah|yep|yup|sure|correct|i do|i have|i did)\b[\s,.!-]*/i;
const NO = /^\s*(no|nope|not really|i don'?t|i do not|i haven'?t|never)\b/i;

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
    const report = (what: string, result: ToolResult) =>
      notes.push(
        'ok' in result
          ? `I've prepared ${what} for you to approve.`
          : `I couldn't propose ${what}: ${result.blocked}`,
      );

    const asked = this.askedGap(ctx);
    let m: RegExpExecArray | null;
    const intents = parseSkillIntents(message);
    if (intents.length) {
      for (const { kind, name } of intents) {
        if (kind === 'remove') {
          report(
            `removing ${name}`,
            await this.tools.proposeRemoveSkill(ctx, { name }),
          );
          continue;
        }
        report(
          `adding ${name}`,
          await this.tools.proposeAddSkill(ctx, {
            name,
            category: skillCategoryFor(ctx.gaps, name),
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
      report(
        `adding ${m[1]}`,
        await this.tools.proposeAddSkill(ctx, {
          name: m[1]!,
          category: skillCategoryFor(ctx.gaps, m[1]!),
        }),
      );
    } else if (asked && NO.test(message)) {
      await this.tools.recordDeclinedKeyword(ctx, { keyword: asked.term });
      notes.push(`No problem, ${asked.term} stays a gap.`);
    } else if (asked && YES.test(message)) {
      report(
        `adding ${asked.term}`,
        await this.tools.proposeAddSkill(ctx, {
          name: asked.term,
          category: skillCategoryFor(ctx.gaps, asked.term),
        }),
      );
      await this.bulletFrom(ctx, message.replace(YES, ''), notes, report);
    } else if (this.roleIn(ctx, message)) {
      // The user says where they used a skill: draft a bullet from their own words.
      await this.bulletFrom(ctx, message.replace(YES, ''), notes, report);
    } else {
      notes.push(
        'Tell me what to add or remove, for example "add Kafka to my skills" or "remove jQuery".',
      );
    }

    const reply = notes.join(' ').trim();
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

  private roleIn(ctx: ToolContext, text: string) {
    const corpus = prepareCorpus(text);
    return ctx.profile.experiences.find((e) => containsTerm(corpus, e.company));
  }

  private async bulletFrom(
    ctx: ToolContext,
    details: string,
    notes: string[],
    report: (what: string, result: ToolResult) => unknown,
  ): Promise<void> {
    const role = this.roleIn(ctx, details);
    if (!role) {
      if (details.trim()) notes.push('Which role was that at?');
      return;
    }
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
  }
}
